# Ether 01: the text-only Qwen pipeline

Ether 01 is the system built by Vidit Sharma and Substrate. It composes separate Qwen models; it does not merge their weights or claim to have trained them.

```text
Text prompt + bounded chat history
  → Qwen2.5-3B-Instruct routes general / code / mixed
  → General: Qwen2.5-7B-Instruct explains in plain language
    Code: Qwen2.5-Coder-7B-Instruct drafts code and edge cases
    Mixed: run both workers concurrently
  → Qwen2.5-7B-Instruct reviews code and substantial reasoning
  → Static syntax check for fenced Python; show reply, code, and route in Canvas
```

An ordinary question costs two model calls. A reviewed coding answer uses three. Mixed requests use up to four. A failed or malformed routing reply uses intent rules, except a provider rate limit stops the turn with its retry interval. If one mixed specialist is rate-limited, Ether 01 returns any surviving draft without another review call; if neither could answer, it preserves the retry interval. Otherwise, a failed review keeps the specialist draft and says so in the route. A review that drops nonempty Canvas code blocks or adds Python syntax failures also keeps the original draft. A missing or mismatched provider model ID is rejected, even if the replacement is another Qwen variant. The reported model must match the exact configured role ID (ignoring casing); configure the ID the provider actually reports. No aliases are inferred. A provider response must report a normal text finish reason of `stop`. Incomplete specialist answers cannot masquerade as complete; a failed router takes the documented built-in path and a failed review preserves the verified specialist draft. If a draft exceeds the 14,000-character review input bound, it is kept in full and the review is explicitly skipped instead of truncating its contents. These response metadata checks are not independent proof of model weights; a trusted provider is still required. A failed specialist isn't silently replaced with a different family. Python syntax checks only parse the source; no generated code is executed or certified correct. Image, video, and voice are outside this text-only path.

## Start with a provider that serves all three roles

Set server-only `QWEN_BASE_URL` to your authorized OpenAI-compatible HTTPS API (including its version path) and `QWEN_API_KEY` to its inference key. The defaults are the original three Qwen2.5 model IDs shown above. If your provider names or serves them differently, set `QWEN_ROUTER_MODEL`, `QWEN_GENERAL_MODEL` and `QWEN_CODE_MODEL` to the exact supported IDs. The coding model must be distinct; use either a third Qwen router or reuse the general Qwen model for routing. The model cards establish that the weights exist, not that a particular provider serves them on its free tier.

- The dedicated FastAPI text API is `POST /api/v1/ether/chat`. Its JSON body is `{"message":"…","history":[]}`. Set `QWEN_SERVICE_TOKEN` to a new high-entropy base64url value to enable server-to-server access. It is disabled by default.
- The existing multipart `POST /api/v1/chat` uses this pipeline when `ROUTING_MODE=qwen` (the new default) for loopback development and retains its existing user authentication. In deployed Qwen mode, the multipart entry point is disabled so requests cannot bypass the gated web app. Media uploads are refused in Qwen mode. Legacy modes remain explicit options for earlier deployments, not the new text-only pipeline.
- To connect the Next.js server, set `ETHER_QWEN_PIPELINE_URL` to the full HTTPS URL ending in `/api/v1/ether/chat` and set `ETHER_QWEN_SERVICE_TOKEN` to the same server token as FastAPI. Never prefix either secret with `NEXT_PUBLIC_`. Do not turn off deployment protection or expose provider keys to the browser.
- The web workspace shows a routing status while Qwen works and displays the final reviewed answer and provenance together. This bridge does not pretend that a buffered review is a token stream. The prior keyless SmolLM2 demo keeps its own explicit label if the Qwen service isn't wired. Once the Qwen bridge is configured, a service error is surfaced rather than silently answered by SmolLM2.

## Verification

```sh
# Run from repository root so imports for both test styles resolve:
PYTHONPATH=api:. python -m unittest discover -s api/tests -v
```

Tests exercise Qwen provider contracts, routing, mixed turns, syntax checks, invalid/shut-off requests and quota errors. These use provider fixtures. Before rollout, run live general, code and mixed questions with the chosen hosted models, verify the returned model IDs, and check sustained latency and costs. No Ollama or on-device inference is required; no provider has been provisioned by this branch. Kernel's default remains unchanged.


## Optional no-key OVHcloud smoke test

The free anonymous service is strictly a **loopback development test**: use `AUTH_MODE=local`, `APP_ENV=development`, `QWEN_ALLOW_ANONYMOUS_SMOKE=true` and `QWEN_BASE_URL=https://oai.endpoints.kepler.ai.cloud.ovh.net/v1`. One candidate profile uses `qwen3-vl-30b-a3b` for routing/explanation/review and `Qwen3.8-27B` for code; only text is sent. Anonymous mode is prohibited on Vercel and cannot activate the server-to-server endpoint. OVHcloud's [anonymous quota is two requests per minute per IP and model](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started), so even a two-model turn can hit it. Do not use this mode for a public rollout.

## Staging quality smoke tests

With the server's existing `QWEN_SERVICE_TOKEN` provided securely in the
environment, point the runner at a staging or loopback instance you control:

```sh
cd api
ETHER_EVAL_URL=https://your-staging-host.example/api/v1/ether/chat python -m evals.quality --case python
```

Omit `--case` to run all five synthetic cases: honest attribution, plain-language
explanation, switching topics after a calculation, Python and Java. Start with
one case on a free provider to check capacity. The runner makes no retries,
stops on service errors such as HTTP 429, and reports only outcome, elapsed
time and checklist failures. Adjust the per-case latency target using
`--max-seconds` (default 40). Output is one JSON object per case; exit status
is 0 on pass, 1 for a failed check, or 2 for invalid setup or a blocked run.

This is a smoke test, not a score for overall intelligence or correctness:
it checks selected answer facts, expected role traces, presence of a code
artifact and Python syntax. It does not run or compile any model-generated
code, certify the Java or Python algorithm, or independently prove provider
model identity. The unit suite also exercises the runner with simulated Qwen
responses; that does not count as a live baseline.
