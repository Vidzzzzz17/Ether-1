"""Optional local text previews; no Ollama, tools, remote prompts or cloud fallback."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import secrets
import socket
import stat
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit
import zipfile


MODEL = "qwen2.5-coder-1.5b-instruct-q4_k_m"
ASSETS = (
    ("llama-b13435-bin-win-cpu-x64.zip", "https://github.com/ggml-org/llama.cpp/releases/download/b13435/llama-b13435-bin-win-cpu-x64.zip", "370cb8d2d0c1735a5fb83eec6d4a6916f39566b9fbb864baee9f0d409b47189c", 512 * 1024**2),
    (MODEL + ".gguf", "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/" + MODEL + ".gguf", "cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046", 1_300_000_000),
)
GENERAL_MODEL = "qwen2.5-1.5b-instruct-q4_k_m"
GENERAL_ASSET = (GENERAL_MODEL + ".gguf",
    "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/dd26da440ef0330c47919d1ecae0966d24022222/" + GENERAL_MODEL + ".gguf",
    "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e", 1_300_000_000)
PROFILES = {
    "ether": "Ether-01 local text preview (single model; not the multi-model pipeline)",
    "edith": "Edith 1 local text preview (single model; no MCP or agent tools)",
}
def system_prompt(profile):
    return (PROFILES[profile] + ". This preview was configured by Vidit Sharma and Substrate. "
            "The foundation model is Qwen2.5-Coder-1.5B-Instruct by Qwen, not newly trained weights. "
            "Answer honestly, concisely and helpfully. You have no tools, computer access, web access "
            "or live information. Do not claim to have performed actions. State uncertainty when appropriate.")
MAX_REPLY = 128 * 1024


def regular(path):
    st = path.lstat()
    return (stat.S_ISREG(st.st_mode) and
            not getattr(st, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0))


def cache_root():
    if platform.system() != "Windows" or platform.machine().lower() not in ("amd64", "x86_64"):
        raise RuntimeError("The pinned local model runtime supports Windows x64 only.")
    local = os.environ.get("LOCALAPPDATA")
    if not local or not Path(local).is_absolute():
        raise RuntimeError("Windows LOCALAPPDATA is unavailable.")
    root = Path(local) / "Substrate" / "LocalModel" / "qwen-coder-v1"
    root.mkdir(parents=True, exist_ok=True)
    # Reject links/junctions in the shared cache path.
    for p in (root, root.parent, root.parent.parent):
        st = p.lstat()
        if not stat.S_ISDIR(st.st_mode) or getattr(st, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0) or p.is_symlink():
            raise RuntimeError("The model cache must be a normal directory.")
    return root


def verify(path, asset):
    if not regular(path) or not 0 < path.stat().st_size <= asset[3]:
        raise RuntimeError("Invalid model cache file: " + asset[0])
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    if h.hexdigest() != asset[2]:
        raise RuntimeError("Model cache checksum failed; existing file left untouched: " + asset[0])


def allowed_download(raw):
    try:
        u = urlsplit(raw)
        h = u.hostname or ""
        return (u.scheme == "https" and not u.username and not u.password and u.port in (None, 443)
                and (h in ("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "huggingface.co")
                     or h.endswith(".huggingface.co") or h.endswith(".hf.co")))
    except ValueError:
        return False


class PinnedRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 6
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed_download(newurl):
            raise RuntimeError("Unexpected model download redirect.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("Unexpected local model redirect.")


def install(root, assets=ASSETS):
    opener = urllib.request.build_opener(PinnedRedirect())
    for asset in assets:
        filename, url, _, maximum = asset
        dest = root / filename
        try:
            verify(dest, asset)
            continue
        except FileNotFoundError:
            pass
        if not allowed_download(url):
            raise RuntimeError("Unapproved model download host.")
        tmp = root / (filename + "." + secrets.token_hex(8) + ".part")
        try:
            with opener.open(url, timeout=45) as r, tmp.open("xb") as out:
                received = 0
                while True:
                    data = r.read(1024 * 1024)
                    if not data:
                        break
                    received += len(data)
                    if received > maximum:
                        raise RuntimeError("Model download exceeded its size limit.")
                    out.write(data)
            verify(tmp, asset)
            try:
                os.link(tmp, dest)
            except FileExistsError:
                verify(dest, asset)  # another app installed it first
        finally:
            tmp.unlink(missing_ok=True)


def unpack_runtime(archive, target):
    total = 0
    with zipfile.ZipFile(archive) as z:
        seen = set()
        for member in z.infolist():
            parts = PurePosixPath(member.filename).parts
            mode = member.external_attr >> 16
            total += member.file_size
            if (not parts or member.filename.startswith("/") or "\\" in member.filename
                    or any(p in (".", "..") or ":" in p or p.endswith((".", " ")) for p in parts)
                    or stat.S_ISLNK(mode) or total > 2 * 1024**3 or member.filename.lower() in seen):
                raise RuntimeError("Unexpected runtime archive member.")
            seen.add(member.filename.lower())
        z.extractall(target)
    matches = list(target.rglob("llama-server.exe"))
    if len(matches) != 1 or not regular(matches[0]):
        raise RuntimeError("Pinned runtime executable not found.")
    return matches[0]


def read_json(response):
    body = response.read(MAX_REPLY + 1)
    if len(body) > MAX_REPLY:
        raise RuntimeError("Local model response too large.")
    return json.loads(body)


def local_request(opener, origin, route, key=None, payload=None, timeout=2):
    headers = {}
    if key:
        headers["Authorization"] = "Bearer " + key
    if payload is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(origin + route, headers=headers,
                                     data=None if payload is None else json.dumps(payload).encode("utf-8"))
    with opener.open(request, timeout=timeout) as response:
        return read_json(response)


def model_chat(root, prompt, profile, *, instruction=None, json_mode=False, model=MODEL):
    instruction = instruction or system_prompt(profile)
    if not prompt.strip() or len(prompt) > 4000:
        raise ValueError("Enter a question of 1–4000 characters.")
    if model not in (MODEL, GENERAL_MODEL):
        raise ValueError("Unsupported local model")
    weights = ASSETS[1] if model == MODEL else GENERAL_ASSET
    for asset in (ASSETS[0], weights):
        try:
            verify(root / asset[0], asset)
        except FileNotFoundError as e:
            raise RuntimeError("Model unavailable. Run the explicit install command first.") from e
    with tempfile.TemporaryDirectory(prefix="ether-edith-runtime-") as runtime:
        exe = unpack_runtime(root / ASSETS[0][0], Path(runtime))
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        key = secrets.token_hex(32)
        origin = "http://127.0.0.1:" + str(port)
        args = [str(exe), "--model", str(root / weights[0]), "--host", "127.0.0.1", "--port", str(port),
                "--api-key", key, "--alias", model, "--ctx-size", "8192", "--parallel", "1",
                "--threads", str(max(1, min((os.cpu_count() or 2) - 1, 8))), "--n-gpu-layers", "0", "--no-webui"]
        systemroot = os.environ.get("SystemRoot", r"C:\Windows")
        env = dict(SystemRoot=systemroot, WINDIR=systemroot, PATH=str(Path(systemroot) / "System32"),
                   TEMP=tempfile.gettempdir(), TMP=tempfile.gettempdir())
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        p = subprocess.Popen(args, cwd=exe.parent, env=env, shell=False, stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                if p.poll() is not None:
                    raise RuntimeError("Local model failed to start.")
                try:
                    models = local_request(opener, origin, "/v1/models", key)
                    if not any(item.get("id") == model for item in models.get("data", [])):
                        continue
                    try:
                        local_request(opener, origin, "/v1/models")
                    except urllib.error.HTTPError as e:
                        if e.code == 401:
                            break
                    raise RuntimeError("Local model authentication check failed.")
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.5)
            else:
                raise RuntimeError("Local model startup timed out.")
            response = local_request(opener, origin, "/v1/chat/completions", key, {
                "model": model, "stream": False, "temperature": 0.1, "max_tokens": 320,
                "messages": [{"role": "system", "content": instruction}, {"role": "user", "content": prompt}],
                **({"response_format": {"type": "json_object"}} if json_mode else {}),
            }, timeout=180)
            choice = response["choices"][0]
            if response.get("model") != model:
                raise RuntimeError("Unexpected response model.")
            if choice.get("finish_reason") != "stop":
                raise RuntimeError("Local model response incomplete; try a shorter question.")
            content = choice["message"]["content"]
            if not isinstance(content, str) or not content.strip():
                raise RuntimeError("Local model returned no text.")
            return content.strip()
        finally:
            if p.poll() is None:
                p.kill()
            p.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description="Optional Ether / Edith local text preview. No Ollama.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("install", help="Explicit one-time model/runtime download, about 1.12 GB.")
    sub.add_parser("status", help="Verify the shared local model cache.")
    chat = sub.add_parser("chat", help="Generate a local text reply from a single model.")
    chat.add_argument("--profile", required=True, choices=PROFILES)
    chat.add_argument("--json", action="store_true", help="Request and validate a JSON object.")
    chat.add_argument("prompt")
    args = parser.parse_args()
    try:
        root = cache_root()
        if args.command == "install":
            install(root)
            print("Verified local model runtime and weights installed.")
        elif args.command == "status":
            for asset in ASSETS:
                verify(root / asset[0], asset)
            print("Verified local model runtime and weights available.")
        else:
            result = model_chat(root, args.prompt, args.profile, json_mode=args.json)
            if args.json and not isinstance(json.loads(result),dict):
                raise ValueError("Expected a JSON object; no fallback used.")
            print(PROFILES[args.profile])
            print("Underlying model:", MODEL)
            # Never emit terminal escape sequences or other non-printing model content.
            print("".join(c for c in result if c.isprintable() or c in "\n\t"))
    except (OSError, RuntimeError, ValueError, KeyError, TypeError, IndexError) as exc:
        print("Local text unavailable:", "".join(c for c in str(exc) if c.isprintable())[:240])
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
