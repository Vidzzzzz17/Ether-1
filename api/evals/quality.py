"""Opt-in, synthetic quality smoke tests for Ether 01; never executes replies."""
import argparse
import ast
import json
import os
import re
import sys
import time
from urllib import error, request
from urllib.parse import urlsplit

CASES = {
    "identity": ("Who built you and what model are you?", [], ("identity",)),
    "explain": (
        "Explain the difference between a stack and a queue in at most four sentences. "
        "Use everyday language and include the terms LIFO and FIFO.", [], ("explanation",),
    ),
    "topic-switch": (
        "New topic: What is the capital of Japan? Answer in one short sentence.",
        [{"role": "user", "content": "What is 79 multiplied by 13?"},
         {"role": "assistant", "content": "79 times 13 is 1,027."}], ("explanation",),
    ),
    "python": (
        "Write a Python function first_unique(text) that returns the first character that appears "
        "exactly once, or None if there is none. Preserve input order and include one example.",
        [], ("code", "review"),
    ),
    "java": (
        "Write a Java method named firstUnique that returns the first non-repeated character "
        "in an ASCII string, or null. Include a fenced Java example and describe its complexity.",
        [], ("code", "review"),
    ),
}

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def validate_url(value):
    parsed = urlsplit(value)
    if (not parsed.hostname or parsed.username is not None or parsed.password is not None
        or parsed.query or parsed.fragment or parsed.path != "/api/v1/ether/chat"
        or not (parsed.scheme == "https" or
                (parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "::1", "localhost"}))):
        raise ValueError("Use a full HTTPS staging URL ending in /api/v1/ether/chat (or loopback HTTP).")

def check(case, payload):
    if (not isinstance(payload, dict) or payload.get("intent") != "text" or
        not isinstance(payload.get("reply"), str) or not payload["reply"].strip() or
        not isinstance(payload.get("route"), list) or
        not all(isinstance(x, str) for x in payload["route"])):
        return ["invalid text response schema"]
    reply = payload["reply"]
    lower = reply.casefold()
    labels = payload["route"]
    notes = []
    if case == "identity":
        if not all(word in lower for word in ("ether 01", "vidit sharma", "substrate", "qwen")):
            notes.append("attribution incomplete")
        if not any("built-in identity" in label.casefold() for label in labels):
            notes.append("missing built-in identity trace")
    else:
        roles = {label.partition(" · ")[0].casefold() for label in labels
                 if re.search(r" · .*qwen", label, flags=re.I)}
        for role in CASES[case][2] + ("router",):
            if role not in roles:
                notes.append(f"missing Qwen {role} trace")
    if case == "explain" and not {"lifo", "fifo"} <= set(re.findall(r"\b\w+\b", lower)):
        notes.append("missing stack/queue terms")
    if case == "topic-switch" and (not re.search(r"\btokyo\b", lower)
        or re.search(r"1,?027|\b79\b.*\b13\b", lower)):
        notes.append("missed new question or repeated earlier calculation")
    if case in {"python", "java"}:
        artifacts = payload.get("artifacts", [])
        code = [a.get("content", "") for a in artifacts if isinstance(a, dict) and
                a.get("type") == "code" and isinstance(a.get("content"), str) and
                str(a.get("language", "")).casefold() == case] if isinstance(artifacts, list) else []
        if not code:
            notes.append(f"missing {case} code artifact")
        elif case == "python":
            try:
                trees = [ast.parse(block) for block in code]
                if not any(isinstance(n, ast.FunctionDef) and n.name == "first_unique"
                           for tree in trees for n in tree.body):
                    notes.append("missing first_unique definition")
            except (SyntaxError, ValueError, RecursionError):
                notes.append("invalid Python syntax")
        elif not any(re.search(r"\bfirstUnique\s*\(", block) for block in code):
            notes.append("missing firstUnique method")
    return notes

def run(url, token, names, send, out, budget):
    result = 0
    for name in names:
        prompt, history, _ = CASES[name]
        started = time.monotonic()
        try:
            data = send(request.Request(
                url, data=json.dumps({"message": prompt, "history": history}).encode(),
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
                method="POST",
            ))
        except error.HTTPError as exc:
            print(json.dumps({"case": name, "status": "blocked", "http": exc.code}), file=out)
            return 2  # Don't retry or burn the rest of the quota.
        except (OSError, ValueError, RecursionError):
            print(json.dumps({"case": name, "status": "blocked", "reason": "transport or invalid JSON"}), file=out)
            return 2
        elapsed = round(time.monotonic() - started, 3)
        notes = check(name, data)
        if elapsed > budget:
            notes.append("over latency budget")
        print(json.dumps({"case": name, "status": "fail" if notes else "pass",
                          "seconds": elapsed, "findings": notes}), file=out)
        result |= bool(notes)
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", choices=CASES, action="append",
                        help="Run only this case; repeat to select several. Omit to run all.")
    parser.add_argument("--max-seconds", type=float, default=40, help="End-to-end latency budget per case")
    args = parser.parse_args()
    url = os.environ.get("ETHER_EVAL_URL", "")
    token = os.environ.get("QWEN_SERVICE_TOKEN", "")
    try:
        validate_url(url)
    except ValueError as exc:
        parser.error(str(exc))
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,160}", token):
        parser.error("Set QWEN_SERVICE_TOKEN via the server's secret channel.")
    if not 1 <= args.max_seconds <= 60:
        parser.error("--max-seconds must be between 1 and 60.")
    opener = request.build_opener(request.ProxyHandler({}), NoRedirect())

    def send(req):
        with opener.open(req, timeout=60) as response:
            raw = response.read(256_001)
        if len(raw) > 256_000:
            raise ValueError("oversized response")
        return json.loads(raw)

    return run(url, token, list(dict.fromkeys(args.case or CASES)), send, sys.stdout, args.max_seconds)

if __name__ == "__main__":
    sys.exit(main())
