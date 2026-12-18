import ast
import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from app.config import get_settings
from app.main import app


ROUTER="Qwen/Qwen2.5-3B-Instruct"
GENERAL="Qwen/Qwen2.5-7B-Instruct"
CODER="Qwen/Qwen2.5-Coder-7B-Instruct"
TOKEN="preview_test_token_for_ether_only_0001"


class QwenPipelineTest(unittest.TestCase):
    def invoke(self, message, responder, *, service=False, authorization=None, env=None, extra=None):
        supplied={"AUTH_MODE":"local","APP_ENV":"development","VERCEL":"0","ROUTING_MODE":"qwen",
            "QWEN_BASE_URL":"https://models.example.test/v1","QWEN_API_KEY":"qwen-fixture-only","QWEN_SERVICE_TOKEN":TOKEN}
        supplied.update(env or {})
        calls=[]
        def handle(request):
            self.assertEqual(str(request.url),"https://models.example.test/v1/chat/completions")
            self.assertEqual(request.headers["authorization"],"Bearer qwen-fixture-only")
            body=json.loads(request.content)
            calls.append(body)
            result=responder(body)
            if isinstance(result,httpx.Response):
                return result
            return httpx.Response(200,json={"model":body["model"],"choices":[{"message":{"content":result},"finish_reason":"stop"}]})
        real=httpx.AsyncClient
        try:
            with patch.dict(os.environ,supplied,clear=True):
                get_settings.cache_clear()
                with patch("app.qwen_pipeline.httpx.AsyncClient",side_effect=lambda **kwargs:real(transport=httpx.MockTransport(handle),**kwargs)):
                    payload={"message":message,**(extra or {})}
                    client=TestClient(app)
                    out=(client.post("/api/v1/ether/chat",json=payload,headers={"Authorization":authorization or ""})
                         if service else client.post("/api/v1/chat",data=payload))
            return out,calls
        finally: get_settings.cache_clear()

    def test_general_question_uses_router_then_explainer(self):
        response,calls=self.invoke("Explain why the Moon has phases.",
            lambda b:'{"route":"general","review":false}' if b["model"]==ROUTER else "We see different portions of the Moon's sunlit side as it orbits Earth.")
        self.assertEqual(response.status_code,200)
        self.assertEqual([c["model"] for c in calls],[ROUTER,GENERAL])
        self.assertIn("orbits Earth",response.json()["reply"])

    def test_coding_routes_then_reviews_and_extracts_canvas_artifact(self):
        def model(b):
            if b["model"]==ROUTER: return '{"route":"code","review":true}'
            if b["model"]==CODER: return "```python\ndef double(x):\n    return x+x\n```"
            return "Returns twice the input.\n```python\ndef double(x):\n    return 2*x\n```"
        response,calls=self.invoke("Write a Python function named double.",model,service=True,authorization="Bearer "+TOKEN)
        self.assertEqual(response.status_code,200)
        self.assertEqual([c["model"] for c in calls],[ROUTER,CODER,GENERAL])
        body=response.json()
        ast.parse(body["artifacts"][0]["content"])
        self.assertIn("not executed", " ".join(body["route"]))

    def test_mixed_work_is_bounded_to_four_calls(self):
        def model(b):
            if b["model"]==ROUTER: return '{"route":"mixed","review":true}'
            if b["model"]==CODER: return "```python\ndef double(x):\n    return 2*x\n```"
            return "An explanation of doubling."
        response,calls=self.invoke("Explain doubling with a toy example, then show Python code.",model)
        self.assertEqual(response.status_code,200)
        self.assertEqual(len(calls),4)
        self.assertEqual({request["model"] for request in calls},{ROUTER,GENERAL,CODER})
        self.assertIn("kept specialist draft", " ".join(response.json()["route"]))

    def test_router_and_review_failures_preserve_the_specialist(self):
        def model(b):
            if b["model"]==ROUTER: return "{invalid"
            if b["model"]==CODER: return "```python\ndef f():\n    return 1\n```"
            return "```python\ndef f(:\n    return 1\n```"
        response,calls=self.invoke("Write a Python function.",model)
        self.assertEqual(len(calls),3)
        self.assertIn("def f()",response.json()["reply"])
        self.assertIn("built-in fallback", " ".join(response.json()["route"]))

    def test_without_hosted_configuration_or_service_auth_never_calls_a_provider(self):
        responder=lambda _:self.fail("Unexpected provider call")
        for params,status in [
            ({"env":{"QWEN_API_KEY":""}},503),
            ({"env":{"QWEN_CODE_MODEL":GENERAL}},503),
            ({"service":True,"authorization":"Bearer invalid"},401),
            ({"extra":{"intent":"image"}},415),
            ({"env":{"VERCEL":"1"}},404),
        ]:
            response,calls=self.invoke("Hello.",responder,**params)
            self.assertEqual(response.status_code,status)
            self.assertEqual(calls,[])

    def test_two_model_profile_reuses_the_general_model_as_router(self):
        def model(b):
            if "Classify" in b["messages"][0]["content"]:
                return '{"route":"code","review":true}'
            if b["model"]==CODER:
                return "```python\ndef f():\n    return 1\n```"
            return "Example:\n```python\ndef f():\n    return 1\n```"
        response,calls=self.invoke("Write a Python function.",model,env={"QWEN_ROUTER_MODEL":GENERAL})
        self.assertEqual(response.status_code,200)
        self.assertEqual([row["model"] for row in calls],[GENERAL,CODER,GENERAL])

    def test_keyless_mode_stays_on_the_documented_loopback_smoke_path(self):
        for env in (
            {"QWEN_API_KEY":"","QWEN_ALLOW_ANONYMOUS_SMOKE":"true","QWEN_BASE_URL":"https://other.example/v1"},
            {"QWEN_API_KEY":"","QWEN_ALLOW_ANONYMOUS_SMOKE":"true","QWEN_BASE_URL":"https://oai.endpoints.kepler.ai.cloud.ovh.net/v1"},
        ):
            response,calls=self.invoke("Write a Python function.",lambda _:self.fail("Anonymous service request must never run"),
                service=True,authorization="Bearer "+TOKEN,env=env)
            self.assertEqual(response.status_code,404)
            self.assertEqual(calls,[])
        response,calls=self.invoke("Write a Python function.",lambda _:self.fail("Anonymous mock host must never run"),
            env={"QWEN_API_KEY":"","QWEN_ALLOW_ANONYMOUS_SMOKE":"true"})
        self.assertEqual(response.status_code,503)
        self.assertEqual(calls,[])

    def test_rate_limited_specialist_does_not_disguise_failure(self):
        response,_=self.invoke("Hello.",lambda b:'{"route":"general","review":false}' if b["model"]==ROUTER
            else httpx.Response(429,headers={"Retry-After":"12"}))
        self.assertEqual(response.status_code,429)
        self.assertEqual(response.headers.get("retry-after"),"12")

    def test_review_cannot_drop_or_empty_one_of_several_canvas_artifacts(self):
        python = "```python\ndef add(x, y):\n    return x + y\n```"
        sql = "```sql\nSELECT 1;\n```"
        both_languages = f"Implementation and query:\n{python}\n{sql}"
        python_test = "```python\nassert add(1, 2) == 3\n```"
        cases = [
            (both_languages, python, ["python", "sql"]),
            (both_languages, python + "\n```sql\n \n```", ["python", "sql"]),
            (both_languages, python + "\n" + python, ["python", "sql"]),
            (python + "\n" + python_test, python, ["python", "python"]),
        ]
        for draft, review, languages in cases:
            with self.subTest(review=review, languages=languages):
                def model(body):
                    if body["model"] == ROUTER:
                        return '{"route":"code","review":true}'
                    return draft if body["model"] == CODER else review
                response, calls = self.invoke("Write some Python and SQL.", model, service=True,
                                              authorization="Bearer " + TOKEN)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(len(calls), 3)
                payload = response.json()
                self.assertEqual(payload["reply"], draft)
                self.assertEqual([a["language"] for a in payload["artifacts"]], languages)
                self.assertIn("Review · kept specialist draft after validation", payload["route"])

    def test_review_can_fix_syntax_and_use_an_equivalent_language_label(self):
        def model(body):
            if body["model"] == ROUTER:
                return '{"route":"code","review":true}'
            if body["model"] == CODER:
                return "```python\ndef f(:\n    return 1\n```"
            return "```py\ndef f():\n    return 1\n```"
        response, calls = self.invoke("Write a Python function.", model)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(calls), 3)
        payload = response.json()
        self.assertIn("def f()", payload["reply"])
        self.assertIn("Review · " + GENERAL, payload["route"])
        self.assertIn("Python syntax · parsed, not executed", payload["route"])

    def test_router_rate_limit_stops_before_reusing_the_same_model(self):
        response, calls = self.invoke("Write a Python function.",
            lambda _: httpx.Response(429, headers={"Retry-After": "17"}),
            service=True, authorization="Bearer " + TOKEN, env={"QWEN_ROUTER_MODEL": GENERAL})
        self.assertEqual([c["model"] for c in calls], [GENERAL])
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers.get("retry-after"), "17")

    def test_mixed_turn_keeps_partial_draft_without_review_after_rate_limit(self):
        def model(body):
            if body["model"] == ROUTER:
                return '{"route":"mixed","review":true}'
            if body["model"] == CODER:
                return httpx.Response(429, headers={"Retry-After": "21"})
            return "Here is the explanation."
        response, calls = self.invoke("Explain then write Python.", model)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(calls), 3)
        self.assertIn("Here is the explanation.", response.json()["reply"])
        self.assertIn("coding specialist did not respond", response.json()["reply"])
        self.assertIn("Review · skipped after provider rate limit", response.json()["route"])

    def test_mixed_turn_preserves_retry_after_when_neither_specialist_answers(self):
        def model(body):
            if body["model"] == ROUTER:
                return '{"route":"mixed","review":true}'
            if body["model"] == GENERAL:
                return httpx.Response(503)
            return httpx.Response(429, headers={"Retry-After": "21"})
        response, calls = self.invoke("Explain then write Python.", model)
        self.assertEqual(len(calls), 3)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers.get("retry-after"), "21")


    def test_specialist_model_metadata_must_match_configured_role(self):
        for returned in (None, "", ROUTER, CODER, "Not-Qwen"):
            with self.subTest(returned=returned):
                def respond(body):
                    if body["model"] == ROUTER:
                        return '{"route":"general","review":false}'
                    payload = {"choices": [{"message": {"content": "Untrusted answer."}, "finish_reason": "stop"}]}
                    if returned is not None:
                        payload["model"] = returned
                    return httpx.Response(200, json=payload)
                result, calls = self.invoke("Explain rain.", respond, service=True, authorization="Bearer "+TOKEN)
                self.assertEqual(result.status_code, 502)
                self.assertEqual(len(calls), 2)
                self.assertNotIn("Untrusted answer", result.text)

    def test_only_normal_text_completion_counts(self):
        for reason in (None, "length", "content_filter", "tool_calls", "function_call", "unknown"):
            with self.subTest(reason=reason):
                def respond(body):
                    if body["model"] == ROUTER:
                        return '{"route":"general","review":false}'
                    return httpx.Response(200, json={"model": GENERAL, "choices": [
                        {"message": {"content": "Unfinished answer."}, "finish_reason": reason}
                    ]})
                result, _ = self.invoke("Explain rain.", respond)
                self.assertEqual(result.status_code, 502)
                self.assertNotIn("Unfinished answer", result.text)

    def test_provider_case_variation_is_accepted_but_alias_is_not(self):
        def respond(body):
            if body["model"] == ROUTER:
                return '{"route":"general","review":false}'
            return httpx.Response(200, json={"model": GENERAL.lower(), "choices": [
                {"message": {"content": "Complete answer."}, "finish_reason": "stop"}
            ]})
        result, _ = self.invoke("Explain rain.", respond)
        self.assertEqual(result.status_code, 200)
        self.assertIn("Explanation · "+GENERAL, result.json()["route"])

    def test_router_wrong_model_is_not_claimed_as_real_router(self):
        def respond(body):
            if body["model"] == ROUTER:
                return httpx.Response(200, json={"model": GENERAL, "choices": [
                    {"message": {"content": '{"route":"mixed","review":true}'}, "finish_reason": "stop"}
                ]})
            return "A general answer."
        result, calls = self.invoke("Explain rain.", respond)
        self.assertEqual(result.status_code, 200)
        self.assertEqual([c["model"] for c in calls], [ROUTER, GENERAL])
        self.assertIn("Router · built-in fallback", result.json()["route"])
        self.assertNotIn("Router · "+ROUTER, result.json()["route"])

    def test_review_wrong_qwen_variant_cannot_replace_real_draft(self):
        draft = "The answer is 42."
        def respond(body):
            if body["model"] == ROUTER:
                return '{"route":"general","review":true}'
            if "Review the candidate" in body["messages"][0]["content"]:
                return httpx.Response(200, json={"model": CODER, "choices": [
                    {"message": {"content": "Wrong model review."}, "finish_reason": "stop"}
                ]})
            return draft
        result, calls = self.invoke("Explain the answer.", respond)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(len(calls), 3)
        self.assertEqual(result.json()["reply"], draft)
        self.assertIn("Review · unavailable; specialist draft kept", result.json()["route"])

    def test_long_complete_draft_is_not_truncated_in_review(self):
        draft = ("Explanation. " * 1200) + "\nA final constraint."
        self.assertGreater(len(draft), 14000)
        def respond(body):
            if body["model"] == ROUTER:
                return '{"route":"general","review":true}'
            if "Review the candidate" in body["messages"][0]["content"]:
                self.fail("A truncated draft should not be sent to review")
            return draft
        result, calls = self.invoke("Explain rain.", respond)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(len(calls), 2)
        self.assertEqual(result.json()["reply"], draft)
        self.assertIn("Review · skipped because complete draft exceeds review limit", result.json()["route"])
