import io
import json
import unittest
from urllib.error import HTTPError
from urllib.request import Request

from evals.quality import CASES, NoRedirect, check, run, validate_url
import test_qwen_pipeline as pipeline


class QualityEvalTest(unittest.TestCase):
    def test_every_case_accepts_real_pipeline_schema_with_model_fixtures(self):
        checker = pipeline.QwenPipelineTest()
        for name, (prompt, history, _) in CASES.items():
            with self.subTest(name=name):
                if name == "python":
                    answer = "Example:\n```python\ndef first_unique(text):\n    return next((c for c in text if text.count(c) == 1), None)\n```"
                elif name == "java":
                    answer = "Example:\n```java\nstatic Character firstUnique(String s) { return null; }\n```"
                elif name == "explain":
                    answer = "A stack is last in, first out (LIFO). A queue is first in, first out (FIFO)."
                else:
                    answer = "The capital of Japan is Tokyo."
                def responder(body):
                    code = name in {"python", "java"}
                    if body["model"] == pipeline.ROUTER:
                        return json.dumps({"route": "code" if code else "general", "review": code})
                    return answer
                response, calls = checker.invoke(prompt, responder, service=True,
                    authorization="Bearer " + pipeline.TOKEN, extra={"history": history})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(check(name, response.json()), [])
                self.assertEqual(len(calls), 0 if name == "identity" else 3 if name in {"python", "java"} else 2)

    def test_topic_switch_detects_stale_math_even_with_correct_city(self):
        payload = {"intent": "text", "reply": "1,027. The capital of Japan is Tokyo.",
                   "route": ["Router · Qwen/router", "Explanation · Qwen/general"]}
        self.assertIn("missed new question or repeated earlier calculation", check("topic-switch", payload))

    def test_rejects_missing_review_and_invalid_python_syntax(self):
        payload = {"intent": "text", "reply": "Here's the function.",
                   "route": ["Router · Qwen/router", "Code · Qwen/coder"],
                   "artifacts": [{"type": "code", "language": "python", "content": "def first_unique(:"}]}
        self.assertEqual(check("python", payload), ["missing Qwen review trace", "invalid Python syntax"])

    def test_stops_on_quota_without_printing_secrets(self):
        attempts = []
        def quota(req):
            attempts.append(json.loads(req.data))
            raise HTTPError(req.full_url, 429, "ignored", {}, None)
        output = io.StringIO()
        self.assertEqual(run("https://staging.example.test/api/v1/ether/chat", "secret",
                             ["identity", "python"], quota, output, 40), 2)
        self.assertEqual(len(attempts), 1)
        self.assertNotIn("secret", output.getvalue())
        self.assertEqual(json.loads(output.getvalue())["http"], 429)

    def test_endpoint_safety(self):
        path = "/api/v1/ether/chat"
        validate_url("https://staging.example.test" + path)
        validate_url("http://127.0.0.1:8000" + path)
        for url in ("http://staging.example.test" + path, "https://user@example.test" + path,
                    "https://example.test" + path + "?secret=x", "https://example.test/other"):
            with self.assertRaises(ValueError):
                validate_url(url)
        self.assertIsNone(NoRedirect().redirect_request(
            Request("https://example.test"), None, 302, "", {}, "https://another.example.test"))
