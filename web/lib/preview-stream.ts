import type { Artifact } from "./types";

export type PreviewReply = { reply: string; artifacts: Artifact[]; route: string[]; evidenceFound?: boolean };
export type PreviewFrame =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "error"; detail: string }
  | { type: "done"; result: PreviewReply };

export async function readPreviewStream(response: Response, onDelta: (text: string) => void, onStatus?: (text: string) => void): Promise<PreviewReply> {
  if (!response.ok || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "Could not send this message.");
    return result as PreviewReply;
  }
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new Error("No response stream.");
  let waiting = "", result: PreviewReply | undefined;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      waiting += item.value;
      let index: number;
      while ((index = waiting.indexOf("\n")) !== -1) {
        const line = waiting.slice(0, index);
        waiting = waiting.slice(index + 1);
        if (!line.trim()) continue;
        const frame = JSON.parse(line) as PreviewFrame;
        if (frame.type === "status") onStatus?.(frame.text);
        if (frame.type === "delta") onDelta(frame.text);
        if (frame.type === "done") result = frame.result;
        if (frame.type === "error") throw new Error(frame.detail);
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  if (!result) throw new Error("The reply was interrupted before it finished.");
  return result;
}
