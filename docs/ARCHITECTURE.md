# Ether-01 architecture

Ether-01 is the application and inference pipeline built by Vidit Sharma and Substrate. It is not a separately trained foundation model. Kernel is a separate product and does not use Ether-01 as its default yet.

## Request flow

```text
Browser: Next.js chat, drafts, uploads, Canvas
    │
    ├── Dictation (optional): browser speech service → editable draft
    ├── Read aloud (optional): browser voice marked local
    │
    └── Same-origin protected Ether-01 web preview (Vercel / Node.js)
          │
          ├── Identity question → built-in name and attribution
          │
          ├── Text/code + optional .txt/.md/.csv
          │     ├─ Select relevant passages → exact file/line source cards
          │     ├─ Stream from configured hosted provider, if present
          │     └─ Fallback: pinned SmolLM2 open weights on server CPU
          │         No fallback after answer text has already streamed
          │
          └── Image prompt, only if configured → image endpoint → Canvas

Separate existing API: FastAPI → text/code/vision specialists
                               → optional model routing/synthesis
                               → optional image, STT, and TTS adapters
```

### Interface and state

The Next.js client handles message drafts, Stop Reply, and opening artifacts in Canvas. In the guest preview, conversation history and saved artifacts live in the browser. If browser storage fails, changes stay in memory for that tab. The original document is not added to a persistent search index. If a Supabase project is configured, the legacy workspace supports authenticated conversation storage; authentication and retention must be tested on the intended production project before exposing the app publicly.

Browser dictation requires a supported browser, microphone permission, and an explicit Start microphone action. Audio may be processed by the browser's speech service. Ether-01 receives the transcript as an editable draft and does not send it automatically.

### Server routing and inference

- **Identity:** a deterministic response to standalone identity questions, rather than model memory or RAG. It credits the project and names the configured backend separately.
- **Text/code:** one same-origin endpoint validates the request and emits newline-delimited status, text deltas, and a terminal result. The UI saves an assistant message only after the terminal result. Stop cancels an in-flight stream.
- **RAG:** simple text matching, not embeddings. The API ranks lines in one small attached text file, sends up to three excerpts with the question, and returns the exact passages separately. A source card is evidence the passage was retrieved, not a guarantee that the generated answer is correct. When an external model is configured, the API may send the question, recent chat turns, and retrieved excerpts to it.
- **Keyless fallback:** [SmolLM2-360M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct), pinned and quantized, runs on server CPU. An instance can reuse the loaded model; cold starts take longer, and the small model is weak at reasoning.
- **Stronger model:** an OpenAI-compatible endpoint with streaming can be configured independently. If the provider fails before it sends text, the server can fall back to the bundled model. If it fails after sending text, the UI reports that failure without appending another model's output.
- **Images:** the web preview only shows Image when its server configuration exists. The image adapter accepts text and expects base64 PNG, JPEG, or WebP from an OpenAI-compatible image-generation endpoint. It does not fetch URLs returned by the provider. Size and time limits apply. This is distinct from image understanding.
- **Specialist API:** the FastAPI application still supports its multipart JSON-response contract and optional specialist adapters. It is not in the keyless preview's chat path. Do not assume configuring the Next.js preview also configures FastAPI.

### Configuration and trust boundary

| Capability | Where to configure |
| --- | --- |
| Stronger text provider | Next.js server environment: ETHER_HOSTED_BASE_URL, ETHER_HOSTED_MODEL, ETHER_HOSTED_API_KEY |
| Image generation | Next.js server environment: ETHER_IMAGE_BASE_URL, ETHER_IMAGE_MODEL, ETHER_IMAGE_API_KEY |
| FastAPI specialists | API project server environment: see api/.env.example |
| Hosted account/history | Matching Supabase configuration in the intended deployment; configure and test access before production |

Provider keys never enter the browser bundle. Keep Vercel Deployment Protection enabled for the preview. The preview endpoints refuse public production use and cross-origin requests and enforce per-request input limits. In-memory limits are per instance, not a production-wide quota. Before a public release add and verify shared per-user quotas, reliable production auth, cost controls, retention policy, and monitoring. Confirm real replies with the selected providers, not just build or health status.

## What is verified, and what is not

| Feature | State |
| --- | --- |
| Identity, bundled server inference, streaming, Stop Reply, text document lookup | Tested using real model responses and browser/API checks on the preview build. |
| Browser dictation | Browser UI, explicit opt-in, and draft handling can be tested with a simulated microphone transcript; a physical microphone/browser speech service must be checked separately. |
| Stronger chat and image providers | Implemented adapters. Provider contracts can be tested with fixtures, but no external provider has been connected or verified in the protected preview. |
| Vision, hosted STT/TTS, public reliability | Not verified as part of the Next.js preview. |
| Kernel integration | Not switched. Verify a stronger model and its behavior before deciding on the default. |

## Authenticated pilot (off by default)

The web app has an opt-in pilot path for a future non-preview deployment. The protected preview still works as before. The pilot verifies a Supabase user session server-side, checks enrollment, and atomically reserves an attempted request against shared database limits. Direct API calls without authentication, enrollment, or a working quota check never reach either model provider.

To stage the pilot, without changing Kernel:
1. Use an Ether-01 Supabase project. Apply the existing workspace schema and storage policies if needed, then `supabase/migrations/20261207000000_ether_inference_access.sql`. Do not apply this to Kernel by default.
2. Set the matching public Supabase URL and publishable key in the web project; put `ETHER_QUOTA_SERVICE_ROLE_KEY` only in the web project's server environment. The quota function is executable by the service role, not by browser roles. Never paste the key into chat or repository source.
3. Enroll explicit test user IDs with an admin SQL session, for example: `insert into ether_private.inference_access (user_id) values ('<actual-user-uuid>');`. Revoke by updating `enabled` to false. User IDs come from verified sessions, never from request bodies.
4. Verify real sign-in and model calls in a staging deployment, then explicitly enable `ETHER_ENABLE_AUTHENTICATED_PILOT=1` for the intended environment. The pilot should stay opt-in until the provider and rollout are approved.
5. Verify unauthorized, unenrolled, accepted, capped, and failed quota cases end to end before sending a public link. Confirm provider spending separately. The migration caps text at 30 attempts/user and 180 attempts overall per UTC hour, and images at 3/user and 12 overall. Attempts count even when a provider fails. These are throttles, not a guarantee of provider pricing or charges.

Limits are shared across instances. The quota table holds account identifiers, hour buckets, and counters; it does not store prompts, transcripts, or provider keys. The current production aliases and Kernel must not be changed as part of creating a test build.
