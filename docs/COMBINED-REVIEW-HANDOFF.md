# Ether-01 and Edith review candidate handoff

This branch combines the source-only reliability changes from two independent
review branches, not from production.

- [Ether-01 inference integrity](https://github.com/vidit5791/Ether-1/pull/1)
  at `1b8c09277c4e76bb90bb8b256f856f6408231477`: exact reported Qwen
  role ID and completion checks; safe handling of complete long drafts.
  The Python API and offline model evidence gate passed all 42 fixture tests.
- [Edith agent cancellation](https://github.com/vidit5791/Ether-1/pull/2)
  at `9ff4da4906f4f0d1732603604fd14e64ffdece54`: deterministic
  read-only agent orchestration now settles on cancellation, retains completed
  evidence, and disregards late results. Five hermetic tests passed first.
  The parent verification subsequently confirmed 59 web tests and a successful
  production web build on that exact branch.

Both commits use the same base (`36ffeafe69bbb86a2a62a1ee0b11856fbfe241d8`).
Their seven changed files do not overlap. The combined review candidate
preserves every tested source file verbatim. The Python and web test/build
results above were obtained from their separate component heads; do not claim
the combined branch itself passed until the following rerun succeeds.

## Reproduce on a clean checkout

Python, from the repository root (PowerShell):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ./api
$env:PYTHONPATH = "api;."
python -m unittest discover -s api/tests -v
```

On POSIX, activate `.venv/bin/activate` and set `PYTHONPATH=api:.`.
The Python suite uses provider fixtures, not live inference.

Node.js 24, from the repository root:

```sh
cd web
npm ci
node --test tests/*.test.mjs
npm run build
```

Use the checked-in lockfile without modifying it to force installation.
Set only documented non-secret placeholder environment configuration when
needed for building; do not send live prompts during tests.

## Independent release gates

See [Ether-01 release checklist](RELEASE-CHECKLIST.md) and [Edith handoff](EDITH-AGENT-HANDOFF.md).

Ether-01 and Edith remain distinct products. Ether-01 must still establish an
authorized, live Qwen inference backend and a better candidate quality score
before any model promotion. Edith must still verify its local launcher and Ollama
alias and real agent/ordinary-model usage. This combined review branch does not
publish a model, create a new checkpoint, enable write tools, spend money, alter
production Kernel, or modify the user's computer. It is not a release.
