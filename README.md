# Ether-01

Ether-01 is Substrate's assistant pipeline. It routes a request to a text, code, or vision role and calls hosted, OpenAI-compatible models. It does not train or merge model weights. No Ollama installation or on-device language model is required.

## Hosted inference

The default adapter uses OVHcloud's HTTPS endpoint and Mistral Small 3.2. The anonymous endpoint is suitable for light testing only: [OVHcloud documents a shared limit of two requests per minute, per IP and model](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started). An upstream rate limit is returned as HTTP 429 with `Retry-After`; Ether-01 does not retry in the background or substitute a canned answer.

- `LLM_BASE_URL`: server-side HTTPS URL ending in `/v1` or the provider's equivalent. Do not include `/chat/completions`, credentials, or query parameters in this URL.
- `LLM_API_KEY`: server-side key for authenticated providers. Leave it empty for the OVHcloud anonymous demo. Never give a provider key to the browser.
- `TEXT_MODEL`, `CODE_MODEL`, `VISION_MODEL`: exact hosted model IDs. The defaults share the same hosted model; different role IDs can be configured.
- `ROUTING_MODE=direct`: Ether-01 selects a role with built-in rules and uses one inference call for a normal chat turn. This is the default for the low-quota preview.
- `ROUTING_MODE=specialist`: optional hosted planning and synthesis using `ROUTER_MODEL` and `COMBINER_MODEL`. This makes multiple calls and requires sufficient quota and models that support the planner's JSON output.

## Try it locally without local inference

The local API is only a web server; model inference still happens at the hosted provider.

```sh
cd api
python -m venv .venv
# Activate the virtual environment for your shell.
pip install -e .
AUTH_MODE=local python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In a second terminal, test the API:

```sh
curl --fail-with-body -F 'intent=text' -F 'message=What is 19 + 23?' http://127.0.0.1:8000/api/v1/chat
```

For the web client, run `npm ci && npm run dev` from `web/`. Use `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000` for this loopback test. In the browser, conversations can remain local, but prompts and included history are sent to the chosen inference provider.

Run the API contract tests with `python -m unittest discover -s tests -v` from `api/`.

## Hosted deployment

Deploy the existing `web` and `api` projects separately. For hosted use, configure a reachable API URL in the web project, set the API's `CORS_ORIGINS` to the exact web origin, and configure matching Supabase authentication in both projects. Keep `AUTH_MODE=supabase` and set `APP_ENV=production` in the hosted API. Local authentication is rejected on Vercel and in non-development environments. For the FastAPI path, configure its provider keys in the API project only. Do not enable public access against a quota intended for brief previews.

`POST /api/v1/chat` accepts the existing multipart contract: `message`, optional `file`, `intent`, and JSON `history`. It returns a completed JSON reply, artifacts, intent and route trace. It does not stream yet. `GET /api/health` only confirms the server responds, not that hosted generation works. Check a real reply before switching any downstream default.

## Optional modalities

Image creation, transcription and speech synthesis still use separately configured services (`IMAGE_API_URL`, `WHISPER_API_URL`, `TTS_API_URL`). They are not included by the hosted text preset. Vision requires a vision-capable model. The optional `audio` dependency can run Whisper where the API is hosted if you choose to install it.

## Model identity

For standalone questions such as “Whose model is this?” or “Which model is this?”, the API answers from built-in product metadata even when the hosting provider is rate-limited. It credits Vidit Sharma and Substrate for Ether-01 and distinguishes the configured text backend from the product. This is model identity, not retrieval-augmented generation (RAG).

## Independent hosted preview

The existing Ether-01 web app includes a protected text preview. Its same-origin Node route runs [Hugging Face SmolLM2-360M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct) on server CPU with pinned open weights. No provider key or Ollama is used for this route. It is enabled only in Vercel preview deployments (which must retain Deployment Protection) and loopback development; the production alias cannot use it. The preview therefore does not change the separate Kernel project or replace the Python specialist service.

The preview is intended for short text and simple code drafts. It shows the actual backend and uses the existing Canvas for fenced code. It stores guest conversations in the browser. The first reply can take longer while the server loads model files. The lightweight model is not a reliability or quality substitute for a larger hosted provider.

### What is still separate

| Area | Status |
| --- | --- |
| Built-in identity and creator attribution | Available independently of model inference. |
| Keyless hosted text preview | Server CPU engine, bounded input, history window, and rate limit; no local model download. |
| Full hosted specialist pipeline | Requires configured model provider (with enough quota) and hosted authentication. Anonymous OVHcloud can return rate-limit errors. |
| Image, vision, speech | Browser dictation and local read-aloud are optional. Image generation requires an image provider. Vision and hosted speech remain separate. |
| Production readiness | Sustained load tests and production auth/configuration are not included in this preview. |
| RAG and Kernel integration | The web preview can retrieve excerpts from attached text. Kernel’s default remains unchanged. |

### Preview chat capabilities

- Live token updates use a newline-delimited JSON stream. Stop reply cancels the request; an interrupted draft is not saved as a completed answer.
- Attach one .txt, .md or .csv document up to 48 KB. Ask a question or say “show relevant excerpts.” Ether-01 selects up to three matching passages and includes their file name and line in source cards. This is lightweight RAG, not a vector database. Sources are excerpts supplied to the model, not a claim every answer is correct. The original file is not uploaded to a permanent server library. Open-weight responses are intended only for light preview use.
- Read aloud is offered when the browser has a local speech voice. This is playback only, not microphone transcription or server-generated audio.
- To use a stronger compatible provider in the protected preview, configure server-only `ETHER_HOSTED_BASE_URL` (HTTPS, ending in `/v1` or equivalent), `ETHER_HOSTED_MODEL`, and `ETHER_HOSTED_API_KEY`. The provider must support OpenAI-compatible streaming Chat Completions. The CPU engine is used when the provider fails before sending text; a half-finished reply is never mixed with another model's output. Relevant document excerpts and recent messages can be sent to the configured provider; the user interface discloses this.
- Browser dictation fills an editable draft after explicit consent. An optional hosted image endpoint can generate a Canvas artifact. Image understanding, hosted voice services, and production capacity and authentication are separate. Kernel's current default is unchanged.

### Quick inference check

From the web workspace, run `node tests/hosted-smoke.mjs` against a running development server on port 4278, or set `ETHER_PREVIEW_URL` for another authorized test server. The suite checks the real streaming route for identity, short facts, basic arithmetic, and a tiny Python function. Passing it does not imply reliable reasoning: the bundled model can still miss simple word problems. For provider-backed deployments, the server falls back to the bundled engine when the configured provider times out before showing text; it won't splice two answers together.

See [the architecture and verification map](docs/ARCHITECTURE.md) for the browser, server, inference providers, and the separate FastAPI runtime.

The [authenticated pilot setup](docs/ARCHITECTURE.md#authenticated-pilot-off-by-default) is opt-in and not deployed live. It includes per-user and shared request limits.

**Current direction:** [Ether 01 Qwen text-only pipeline](docs/ETHER-01-QWEN.md). This supersedes the earlier preview experiments as the intended architecture; the basic keyless preview is not the Qwen pipeline.

## Ether-01 MCP preview

Set `ETHER_ENABLE_READ_ONLY_MCP=1` on the web preview (or in `web/.env.local`
for development). For hosted staging, keep Vercel Deployment Protection enabled.
The tools are unavailable on production even if the flag is set there.

In the chat composer, send `/mcp` for a list. Try:

- `/github commits`: recent public commits on the default branch.
- `/github builds`: recent public Actions workflow status for this repository.
- `/github issue 12`: read an Ether-01 public issue by number.
- `/docs architecture` or `/docs qwen`: read a pinned project-doc excerpt with its source.

The catalog contains 43 read-only MCP connections: GitHub and Project Docs,
35 built-in public API wrappers, and six official remote documentation servers. Try `/mcp npm zod`, `/mcp maven junit:junit`,
`/mcp hf Qwen3.5-2B`, `/mcp crossref attention is all you need`, or
`/mcp worldbank IND`. Run `/mcp` for every command and its example. If a
source command has no lookup term, it runs the example.

| Category | Sources |
| --- | --- |
| Packages | npm, PyPI, crates.io, Go Module Proxy, RubyGems, Packagist, NuGet, Maven Central, Hex, Homebrew, CocoaPods, deps.dev, Docker Hub, Debian Sources, pub.dev, JSR |
| Coding and models | Hugging Face, GitLab, Stack Overflow, Hacker News, MDN Web Docs, endoflife.date, Microsoft Learn, Web Platform Status, Official MCP Registry |
| Research and reference | Wikipedia, Wikidata, Open Library, Crossref, Research Organization Registry, DataCite, Wiktionary, Openverse |
| Public data | World Bank, USGS Earthquakes |

The backend opens an MCP SDK session only with the selected server. Built-in
integrations wrap public APIs using one fixed GET. Remote integrations use
Streamable HTTP with a pinned endpoint and a single reviewed read-only tool.
Only the lookup term goes to the selected server; do not enter sensitive terms.
No private accounts are connected. No chat history, attachments, or tool output is
sent to any model provider. There are no write, shell, arbitrary URL, or file
tools. Public APIs can throttle or be temporarily unavailable. Normal model
routing and model weights are unchanged.

In the protected preview, open **Edith 1** at `/edith`. Edith 1 is the agent workspace; Ether‑01 remains the separate model. In Ether chat, these commands open the same read-only runtime:

- `/edith compare Node.js and Python support dates`
- `/edith check CSS grid compatibility` (Web Platform Status and MDN)
- `/edith how do I configure Azure App Service deployment slots?`
- `/edith evaluate the npm package zod`
- `/edith research CSS container queries`
- `/edith find fetch on MDN and look up zod on npm`
- `/edith check the latest commits then show the architecture`

Edith 1 validates the entire request before it runs anything, makes up to
three named read-only lookups, shows progress and reports failed steps
separately from verified results. Independent lookups run in parallel; use
`then` for ordered requests. For supported tasks, it selects sources from the goal without needing tool names.
For Microsoft documentation, it can fall back to the public Learn search
if the official MCP returns no references or is unavailable. Only a fixed
fallback may run; results never decide what to call. Explicit research can
optionally ask a configured Qwen bridge to select a predefined read-only
workflow. There is no free-form tool execution, and results are never fed
into the planner. See the [Edith 1 runtime harness and hooks](docs/AGENT-HARNESS.md)
for guardrails and configuration. Unsupported or ambiguous requests show
examples instead of guessing.

Official remote documentation: [Cloudflare](https://github.com/cloudflare/mcp-server-cloudflare),
[Microsoft Learn](https://learn.microsoft.com/en-us/training/support/mcp),
[AWS Knowledge](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-sync-records.html),
[Astro](https://docs.astro.build/guides/build-with-ai/),
[OpenAI Docs](https://developers.openai.com/learn/docs-mcp), and
[Context7 for Next.js](https://github.com/upstash/context7).
`/mcp registry astro` finds catalog entries, not installations. Adding a remote
provider requires a reviewed entry in `web/lib/ether-mcp-remote.ts`, a pinned
vendor HTTPS endpoint, a verified read-only search method, citation allowlists,
timeouts, and passing live and mock tests. Do not auto-install registry results.

Run the MCP tests with Node 24: `cd web && node --test tests/*.test.mjs`.
