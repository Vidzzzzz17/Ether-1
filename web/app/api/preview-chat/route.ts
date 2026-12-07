import { BACKEND, PreviewBusy, builtInIdentity, generatePreview } from "@/lib/preview-engine";

export const runtime = "nodejs";
export const maxDuration = 60;

const limits = new Map<string, { count: number; until: number }>();
function allow(key: string) {
  const now = Date.now();
  for (const [client, row] of limits) if (row.until <= now) limits.delete(client);
  const row = limits.get(key);
  if (!row) {
    if (limits.size >= 256) return false;
    limits.set(key, { count: 1, until: now + 60_000 });
    return true;
  }
  if (row.count >= 6) return false;
  row.count++;
  return true;
}
const fail = (status: number, detail: string) => Response.json({ detail }, { status,
  headers: status === 429 ? { "Retry-After": "60" } : undefined,
});

export async function POST(request: Request) {
  // Vercel Deployment Protection covers preview deployments. Do not expose the
  // test backend at the public production alias. Loopback dev is for testing.
  if (process.env.VERCEL_ENV !== "preview" && process.env.NODE_ENV !== "development")
    return fail(404, "Preview only.");
  // Next normalizes request.url to its internal hostname on some deployments.
  // Match the browser origin to the incoming Host instead.
  let origin: URL;
  try { origin = new URL(request.headers.get("origin") ?? ""); }
  catch { return fail(403, "Send the message from the Ether-01 preview."); }
  const loopback = process.env.VERCEL !== "1" && ["localhost", "127.0.0.1"].includes(origin.hostname);
  if (origin.host !== request.headers.get("host") || (origin.protocol !== "https:" && !loopback)
      || request.headers.get("sec-fetch-site") === "cross-site")
    return fail(403, "Send the message from the Ether-01 preview.");
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return fail(415, "Send a JSON chat request.");
  const sizeLimit = 20_000;
  if (Number(request.headers.get("content-length")) > sizeLimit) return fail(413, "This draft is too long.");
  const reader = request.body?.getReader();
  if (!reader) return fail(400, "Enter a message.");
  let payload: { message?: unknown; history?: unknown };
  try {
    const decoder = new TextDecoder();
    let body = "", bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > sizeLimit) { await reader.cancel(); return fail(413, "This draft is too long."); }
      body += decoder.decode(value, { stream: true });
    }
    payload = JSON.parse(body + decoder.decode());
    if (!payload || typeof payload !== "object") return fail(400, "Enter a message.");
  } catch { return fail(400, "Invalid chat request."); }
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (!message) return fail(400, "Enter a message.");
  if (message.length > 2200) return fail(413, "The preview accepts up to 2,200 characters per message.");
  const id = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "preview";
  if (!allow(id)) return fail(429, "The preview has a short per-minute limit. Try again in a minute.");
  const identity = builtInIdentity(message);
  if (identity) return Response.json({ reply: identity, artifacts: [], route: ["Ether-01 · Built-in identity"] });
  const turns = Array.isArray(payload.history) ? payload.history.slice(-8).flatMap(turn =>
    turn && (turn.role === "assistant" || turn.role === "user") && typeof turn.content === "string"
      ? [{ role: turn.role as "user" | "assistant", content: turn.content.slice(0, 1200) }] : [],
  ) : [];
  try {
    const reply = await generatePreview(message, turns, request.signal);
    const artifacts = [...reply.matchAll(/\x60\x60\x60([\w+-]*)\r?\n([\s\S]*?)\x60\x60\x60/g)].slice(0, 3).map(match => ({
      id: crypto.randomUUID(), type: "code", title: "Code draft", language: match[1] || "text", content: match[2].trim(),
    }));
    return Response.json({ reply, artifacts, route: ["Server inference · " + BACKEND] });
  } catch (error) {
    if (error instanceof PreviewBusy) return fail(429, "The preview is answering another request. Try again shortly.");
    if (error instanceof RangeError) return fail(413, error.message);
    console.error("Ether-01 preview generation failed", error instanceof Error ? error.name : "unknown");
    return fail(503, "The hosted model could not finish. If it is starting up, try again shortly.");
  }
}
