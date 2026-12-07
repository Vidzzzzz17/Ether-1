import type { Artifact } from "./types";

export function imageProvider() {
  const raw = process.env.ETHER_IMAGE_BASE_URL;
  const key = process.env.ETHER_IMAGE_API_KEY;
  const name = process.env.ETHER_IMAGE_MODEL;
  if (!raw || !key || !name) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return;
    return { endpoint: url.href.replace(/\/$/, "") + "/images/generations", key, name };
  } catch { return; }
}

export async function createPreviewImage(prompt: string, signal: AbortSignal): Promise<Artifact> {
  const provider = imageProvider();
  if (!provider) throw new Error("Image provider unavailable");
  const response = await fetch(provider.endpoint, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
    headers: { Authorization: "Bearer " + provider.key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: provider.name, prompt, n: 1, size: "1024x1024", response_format: "b64_json" }),
  });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error("Image provider error"); }
  const maxSize = 1_500_000;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let raw = "";
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      raw += item.value;
      if (raw.length > maxSize) throw new Error("Image response too large");
    }
  } finally { await reader.cancel().catch(() => {}); }
  const b64 = JSON.parse(raw)?.data?.[0]?.b64_json;
  if (typeof b64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Error("Provider did not return image bytes");
  const bytes = Buffer.from(b64, "base64");
  const mime = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "image/png" :
    bytes.subarray(0, 3).equals(Buffer.from([255,216,255])) ? "image/jpeg" :
    bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP" ? "image/webp" : "";
  if (!mime) throw new Error("Unsupported image type");
  return { id: crypto.randomUUID(), type: "image", title: "Generated image", url: `data:${mime};base64,${b64}` };
}
