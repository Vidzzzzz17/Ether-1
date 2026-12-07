import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import HOSTED_MODEL, Settings, get_settings
from app.main import app


class HostedChatTest(unittest.TestCase):
    def tearDown(self):
        get_settings.cache_clear()

    def call(self, prompt, handler, environment=None):
        real_client = httpx.AsyncClient
        test_environment = {"AUTH_MODE": "local", "ROUTING_MODE": "direct", "APP_ENV": "development", "VERCEL": "0"}
        test_environment.update(environment or {})
        with patch.dict(os.environ, test_environment, clear=True):
            get_settings.cache_clear()
            with patch("app.handlers.text.httpx.AsyncClient",
                       side_effect=lambda **options: real_client(transport=httpx.MockTransport(handler), **options)):
                return TestClient(app).post("/api/v1/chat", data={"message": prompt, "intent": "text"})

    def test_direct_mode_routes_code_and_calls_host_once(self):
        seen = []
        def provider(request):
            seen.append(request)
            data = json.loads(request.content)
            self.assertEqual(data["model"], "hosted-code-fixture")
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
                "reply": "Use this function.",
                "artifacts": [{"type": "code", "title": "Example", "content": "def double(n): return n * 2", "language": "python"}],
            })}}]})
        response = self.call("Write a Python function to double n.", provider, {"CODE_MODEL": "hosted-code-fixture"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(seen), 1)
        self.assertEqual(seen[0].url.scheme, "https")
        self.assertNotIn("authorization", seen[0].headers)
        self.assertEqual(response.json()["artifacts"][0]["language"], "python")
        self.assertEqual(response.json()["route"], ["Router · Ether-01 intent rules", "Code · hosted-code-fixture"])

    def test_text_and_server_managed_credentials(self):
        def provider(request):
            self.assertEqual(request.headers["authorization"], "Bearer test-only")
            self.assertEqual(json.loads(request.content)["model"], HOSTED_MODEL)
            return httpx.Response(200, json={"choices": [{"message": {"content": "42"}}]})
        reply = self.call("What is 19 + 23?", provider, {"LLM_API_KEY": "test-only"})
        self.assertEqual(reply.json()["reply"], "42")

    def test_rate_limit_is_honored(self):
        reply = self.call("Hello.", lambda _: httpx.Response(429, headers={"Retry-After": "9"}))
        self.assertEqual(reply.status_code, 429)
        self.assertEqual(reply.headers["retry-after"], "9")

    def test_no_ollama_and_no_public_local_auth(self):
        with self.assertRaises(ValidationError):
            Settings(llm_base_url="http://127.0.0.1:11434/v1")
        reply = self.call("Hello.", lambda _: self.fail("provider must not be called"), {"VERCEL": "1"})
        self.assertEqual(reply.status_code, 503)

    def test_empty_upstream_text_is_not_a_fake_success(self):
        reply = self.call("Hello.", lambda _: httpx.Response(200, json={"choices": [{"message": {"content": ""}}]}))
        self.assertEqual(reply.status_code, 502)
