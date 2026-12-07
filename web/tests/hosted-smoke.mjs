import assert from "node:assert/strict";

const base = process.env.ETHER_PREVIEW_URL ?? "http://127.0.0.1:4278";
for (const [ask, expected] of [
  ["Who made you?", /Vidit Sharma and Substrate/],
  ["What color is a ripe banana? Answer in one word.", /\byellow\b/i],
  ["Which city is the capital of Japan?", /\bTokyo\b/],
  ["What is 2 + 2? Just the number.", /\b4\b/],
  ["Write a Python function named double that returns twice its input.", /def double[\s\S]*(?:\*\s*2|2\s*\*)/],
]) {
  const r = await fetch(base + "/api/preview-chat", {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin },
    body: JSON.stringify({ message: ask, stream: true }), signal: AbortSignal.timeout(60_000),
  });
  assert.equal(r.status, 200);
  const streaming = r.headers.get("content-type")?.includes("application/x-ndjson");
  let result;
  if (streaming) {
    const frames = (await r.text()).trim().split("\n").map(JSON.parse);
    assert(frames.some(f => f.type === "delta"));
    assert.equal(frames.at(-1).type, "done");
    result = frames.at(-1).result;
  } else result = await r.json();
  assert.match(result.reply, expected);
  console.log(ask, "→", result.reply.split("\n")[0]);
}
