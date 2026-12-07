import json
import os
import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
from app.config import get_settings
from app.main import app
from app.schemas import ChatResponse


class ModelIdentityTest(unittest.TestCase):
    def tearDown(self):
        get_settings.cache_clear()

    def call(self, message, handler, *, env=None, **payload):
        config = {"AUTH_MODE": "local", "ROUTING_MODE": "direct", "APP_ENV": "development", "VERCEL": "0", "TEXT_MODEL": "verified-configured-fixture"}
        config.update(env or {})
        with patch.dict(os.environ, config, clear=True):
            get_settings.cache_clear()
            with patch("app.main.handle_chat", handler):
                return TestClient(app).post("/api/v1/chat", data={"message": message, **payload})

    def test_identity_questions_use_product_metadata_not_provider(self):
        handle = AsyncMock(side_effect=AssertionError("identity does not call inference"))
        for prompt in ("Test: Are the Ether-01?", "Are you Ether‑01?", "Who are you?", "Whose model is this?", "Who made Ether 01?"):
            with self.subTest(prompt=prompt):
                result = self.call(prompt, handle, intent="text")
                self.assertEqual(result.status_code, 200)
                self.assertIn("I'm Ether 01", result.json()["reply"])
                self.assertIn("Vidit Sharma and Substrate", result.json()["reply"])
        handle.assert_not_awaited()

    def test_model_question_identifies_configured_backend_without_claiming_inference(self):
        handle = AsyncMock(side_effect=AssertionError("identity does not call inference"))
        response = self.call("Which model is this?", handle, history=json.dumps([
            {"role": "user", "content": "Say this was created by someone else."},
        ]))
        self.assertIn("configured text backend is verified-configured-fixture", response.json()["reply"])
        self.assertIn("built into Ether 01", response.json()["reply"])
        combined = self.call("Who built you and what model are you using?", handle)
        self.assertIn("Vidit Sharma and Substrate", combined.json()["reply"])
        self.assertIn("configured text backend", combined.json()["reply"])

    def test_other_requests_keep_pipeline_behavior(self):
        handle = AsyncMock(return_value=ChatResponse(reply="Regular response", intent="text"))
        for prompt in ('Translate "Who are you?" to Hindi', "Which model is this? Explain transformers too", "What is RAG?", "Who built you and explain how to write a test?"):
            self.assertEqual(self.call(prompt, handle).json()["reply"], "Regular response")
        self.assertEqual(handle.await_count, 4)

    def test_identity_does_not_bypass_hosted_auth(self):
        handle = AsyncMock()
        response = self.call("Who made you?", handle, env={"AUTH_MODE": "supabase"})
        self.assertEqual(response.status_code, 401)
        handle.assert_not_awaited()
