import { pilotConfigured, requireInferenceAccess } from "@/lib/inference-access";
import { previewEnabled, samePreviewOrigin } from "@/lib/preview-access";
import { createPreviewImage, imageProvider } from "@/lib/preview-image";

export const runtime = "nodejs";
export const maxDuration = 50;

const fail = (status: number, detail: string) => Response.json({ detail }, { status });
let lastStart = 0;
let running = false;

export async function POST(request: Request) {
  if (process.env.ETHER_ENABLE_LEGACY_IMAGE !== "1") return fail(404, "Image generation is paused.");
  if ((!previewEnabled() && !pilotConfigured()) || !imageProvider()) return fail(404, "Image generation is not connected.");
  if (!samePreviewOrigin(request)) return fail(403, "Send the request from the Ether-01 preview.");
  if (!request.headers.get("content-type")?.startsWith("application/json")) return fail(415, "Expected a JSON request.");
  const reader = request.body?.getReader();
  if (!reader) return fail(400, "Describe an image.");
  let raw = "", bytes = 0, prompt = "";
  try {
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 6000) { await reader.cancel(); return fail(413, "Shorten the description."); }
      raw += decoder.decode(value, { stream: true });
    }
    const payload = JSON.parse(raw + decoder.decode());
    prompt = typeof payload?.message === "string" ? payload.message.trim() : "";
  } catch { return fail(400, "Describe an image."); }
  if (!prompt || prompt.length > 1000) return fail(400, "Use a description of 1 to 1,000 characters.");
  const access=await requireInferenceAccess(request,"image");
  if ("response" in access) return access.response;
  if (running || (access.mode==="preview" && Date.now()-lastStart < 15_000)) return fail(429, "The image service is busy. Try again shortly.");
  running = true;
  lastStart = Date.now();
  try {
    const artifact = await createPreviewImage(prompt, request.signal);
    return Response.json({ reply: "Your image is in Canvas.", route: ["Hosted image provider"], artifacts: [artifact] },
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail(503, "The image provider could not finish the request.");
  } finally { running = false; }
}
