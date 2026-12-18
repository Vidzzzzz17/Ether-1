# Edith 1 / read-only agent runtime handoff

Edith 1 is the agent-oriented system and must remain distinct from Ether-01's
foundation-model pipeline. This repository contains a deterministic read-only
Agent preview/harness, not a distributable standalone Edith model checkpoint.
Its `/agent` commands plan up to three public lookups through explicit built-in
MCP wrappers, with bounded execution and no arbitrary model-directed writes.

## Local preview (Node.js 24, no paid model credentials required)

From this branch's repository checkout:

```powershell
cd web
npm ci
node --test tests/agent.test.mjs tests/agent-deadline.test.mjs tests/mcp.test.mjs
$env:ETHER_ENABLE_READ_ONLY_MCP = "1"
npm run dev -- --hostname 127.0.0.1
```

The test suite uses fixture responses; do not enter credentials or private
search terms. Open the localhost URL printed by the dev server. Use the Agent
mode and a public-only lookup such as:

- `/agent compare Node.js and Python support dates`
- `/agent find fetch on MDN and look up zod on npm`
- `/agent check the latest commits then show the architecture`

These commands use public source requests. Do not send private account data,
files, secrets, or confidential project details in a lookup. No external model
is required for these deterministic Agent commands; normal model chat is a
different path and may require an inference backend.

The agent now settles the user-visible lookup window after cancellation or its
18-second deadline whether or not a connector cooperates. Results that complete
before cancellation can be retained; late results are ignored and late
rejections consumed. The actual upstream operation still needs to honor the
signal to stop its background work. No write connectors or expanded access are
included.

The five new cancellation/progress tests passed in a hermetic Node 24
environment using the real planner, catalog and command parser with transport
disabled. A complete dependency installation and real SDK integration run are
still required; no live provider or MCP service was contacted by those tests.

## Existing local Ollama installation (separate from this repo)

If an Edith launcher already exists, keep its files and configuration intact.
Check the running Ollama service with `ollama list` and `ollama ps`. If it
uses a separate loopback port, query that same service:

```powershell
# Example only; match the configured launcher port.
$env:OLLAMA_HOST = "127.0.0.1:11435"
ollama list
ollama ps
```

Only run `ollama run edith-1` if its exact alias is shown. If absent, inspect
the existing local launcher and original Modelfile before recreating it.
Running a base Qwen model in Ollama is not the same as running Edith with the
agent harness, tools and permissions. Do not pull another model or start a
paid provider merely to solve the alias mismatch.

## Release gates

- [x] Hermetic agent cancellation regression tests passed.
- [ ] Full dependency-installed MCP test suite and production web build.
- [ ] Local launcher/service and model alias verified on the owner's PC.
- [ ] Real ordinary model answers and read-only agent lookups verified.
- [ ] Any future external write tool separately designed, scoped, authorized,
  tested in a sandbox, and made auditable.

Existing Kernel hosting remains untouched. This change is a review-only source
candidate; it does not install, publish, or deploy Edith.
