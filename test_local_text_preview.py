import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import local_text_preview as app


class PreviewTests(unittest.TestCase):
    def test_profile_identity_and_limits(self):
        self.assertIn("Ether-01 local text preview", app.system_prompt("ether"))
        self.assertIn("Edith 1 local text preview", app.system_prompt("edith"))
        for profile in app.PROFILES:
            self.assertIn("Qwen2.5-Coder", app.system_prompt(profile))
            self.assertIn("no tools", app.system_prompt(profile))

    def test_no_automatic_install(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(app, "install") as install:
            with self.assertRaisesRegex(RuntimeError, "explicit install"):
                app.model_chat(Path(tmp), "Hi", "ether")
            install.assert_not_called()

    def test_invalid_question(self):
        with self.assertRaises(ValueError):
            app.model_chat(Path("."), "x" * 4001, "edith")

    def test_hash_and_size(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "asset"
            p.write_bytes(b"known")
            asset = ("asset", "", hashlib.sha256(b"known").hexdigest(), 10)
            app.verify(p, asset)
            p.write_bytes(b"changed")
            with self.assertRaisesRegex(RuntimeError, "checksum"):
                app.verify(p, asset)

    def test_download_hosts(self):
        self.assertTrue(app.allowed_download("https://huggingface.co/Qwen/model"))
        self.assertFalse(app.allowed_download("https://huggingface.co.attacker.test/foo"))
        self.assertFalse(app.allowed_download("http://github.com/file"))

    def test_archive_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "bad.zip"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("../llama-server.exe", b"payload")
            with self.assertRaisesRegex(RuntimeError, "archive"):
                app.unpack_runtime(p, Path(tmp) / "out")


if __name__ == "__main__":
    unittest.main()
