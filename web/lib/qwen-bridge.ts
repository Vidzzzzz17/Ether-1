import type { Artifact } from "./types";
import type { PreviewReply } from "./preview-stream";

export class QwenBridgeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function settings() {
  const raw = process.env.ETHER_QWEN_PIPELINE_URL;
  const token = process.env.ETHER_QWEN_SERVICE_TOKEN;
  if (!raw || !token || !/^[A-Za-z0-9_-]{32,160}$/.test(token)) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/api/v1/ether/chat") return;
    return { url: url.href, token };
  } catch { return; }
}

export const qwenBridgeConfigured = () => Boolean(settings());

export async function qwenPipelineReply(message: string, history: {role:"user"|"assistant";content:string}[], signal: AbortSignal): Promise<PreviewReply> {
  const bridge = settings();
  if (!bridge) throw new QwenBridgeError(503, "The Ether 01 Qwen pipeline is not connected.");
  try {
    const response = await fetch(bridge.url, { method:"POST",cache:"no-store",redirect:"error",
      signal:AbortSignal.any([signal,AbortSignal.timeout(43_000)]),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+bridge.token},
      body:JSON.stringify({message,history}),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status===429) throw new QwenBridgeError(429,"The Qwen provider is busy. Try again shortly.");
      throw new QwenBridgeError(503,"The Ether 01 Qwen pipeline could not answer.");
    }
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let payload="";
    try {
      while (true) {
        const chunk=await reader.read();
        if (chunk.done) break;
        payload+=chunk.value;
        if (payload.length>130_000) throw new Error("Oversized pipeline reply");
      }
    } finally { await reader.cancel().catch(()=>{}); }
    const result=JSON.parse(payload);
    if (typeof result.reply!=="string" || !result.reply.trim() || result.reply.length>30_000) throw new Error("Empty pipeline reply");
    const artifacts:Artifact[]=Array.isArray(result.artifacts) ? result.artifacts.slice(0,6).flatMap((a:Artifact)=>
      a?.type==="code" && typeof a.content==="string" ? [{
        id:crypto.randomUUID(), type:"code" as const,
        title:typeof a.title==="string"?a.title.slice(0,100):"Code draft",
        content:a.content.slice(0,25_000), language:typeof a.language==="string"?a.language.slice(0,24):"text",
      }] : []) : [];
    const route:string[]=Array.isArray(result.route) ? result.route.filter((x:unknown)=>typeof x==="string").slice(0,9).map((x:string)=>x.slice(0,160)) : [];
    return {reply:result.reply,artifacts,route};
  } catch (error) {
    if (error instanceof QwenBridgeError) throw error;
    throw new QwenBridgeError(503,"The Ether 01 Qwen pipeline could not answer.");
  }
}
