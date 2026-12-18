# Ether-01 release handoff

Ether-01 is a text-only Qwen pipeline by Vidit Sharma and Substrate, not a new
foundation-model checkpoint. The Python API coordinates routing, specialist
drafts and review. The Next.js preview is a separate client. Keep Kernel and
Edith out of this release unless their integration is separately approved.

## 1. Verify the source locally (no credentials or paid inference required)

From repository root, with Python 3.11+:

```sh
python -m venv .venv
# Activate .venv with the shell-specific command.
python -m pip install -e ./api
# POSIX:
PYTHONPATH=api:. python -m unittest discover -s api/tests -v
# For PowerShell, set $env:PYTHONPATH = "api;." then run the same unittest command.
```

This branch's 42 Python tests passed using synthetic provider fixtures. They
include routing, model identity claims, API authentication, exact reported role
IDs, incomplete replies, review fallback and the paired evaluation gate. These
checks do not establish live model quality or a deployed service.

For the web client, see the package scripts in `web/package.json`. Build and
verify that model/provenance labels and error states are visible before exposing
the preview.

## 2. Select an authorized inference backend

Read [ETHER-01-QWEN.md](ETHER-01-QWEN.md). In the server environment, configure
the authorized HTTPS Qwen endpoint, key, model IDs and a high-entropy service
token without committing any secrets. The provider must serve a distinct coding
specialist and report the model ID for each role, matching the configured ID
case-insensitively. The router may reuse the general specialist.

Do not enable anonymous-provider smoke mode for public hosting. It is a bounded
loopback test, and shared free quotas can block even a single turn. There is no
verified unlimited free hosted Qwen provider in this handoff. Do not substitute
an unrelated small model and label the result Ether-01 Qwen.

## 3. Exercise the actual API before rollout

Use the authorized staging endpoint and run the existing evaluation runner:

```sh
# Do not type the secret into command history; inject via secure environment.
cd api
python -m evals.quality --case identity
python -m evals.quality --case python
```

Set ETHER_EVAL_URL to the staging URL ending in /api/v1/ether/chat and supply
QWEN_SERVICE_TOKEN from its existing secret channel. Identity is built-in and
does not by itself prove inference works. Obtain a real response to coding,
general and mixed requests. Record actual reported model IDs, latency and
429/other errors. Stop if quota is exhausted. The runner performs smoke checks,
not executable correctness tests.

## 4. Promote a checkpoint only with evidence

Follow [MODEL-HARNESS.md](MODEL-HARNESS.md). Keep the baseline and candidate
generation settings, prompts, locked suite and model/adapter revisions fixed.
Review functional results in an isolated environment. The most recent
documented local pilot found a tie (one of three functional tasks passed for both
base and round-two LoRA), so round two is not qualified for promotion. This
branch does not retest that pilot or train new weights.

A harness exit 0 means a candidate qualifies for human review only, not that it
was deployed. Never share raw prompt logs or model/API keys in GitHub.

## 5. Release gate

- [x] Source-level API and offline evidence-gate regression checks passed.
- [ ] Authorized live Qwen specialist pipeline verified end-to-end.
- [ ] Real candidate demonstrates improvement without regressions.
- [ ] Web build, access control, actual reply UI and rollback independently verified.
- [ ] Explicit approval to promote the candidate and connect external consumers.

Stop at the first failing gate. The current branch is a review candidate, not a
publicly launched model. It changes no production endpoint and makes no
subscription, compute-cost or model-quality guarantees.
