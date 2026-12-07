import assert from "node:assert/strict";
import test from "node:test";
import { selectSources } from "../lib/preview-documents.ts";
import { readPreviewStream } from "../lib/preview-stream.ts";

test("document retrieval selects relevant lines and doesn't invent a match", () => {
  const doc={name:"launch.txt",text:"Owner: Nisha.\r\nLaunch deadline: 26 February.\nCatering budget: INR 20000."};
  assert.deepEqual(selectSources("What is the launch deadline?",doc),
    [{name:"launch.txt",start:2,end:2,text:"Launch deadline: 26 February."}]);
  assert.deepEqual(selectSources("What is the venue address?",doc),[]);
});

function response(parts) {
  return new Response(new ReadableStream({
    start(controller) { for (const part of parts) controller.enqueue(new TextEncoder().encode(part)); controller.close(); },
  }), {headers:{"content-type":"application/x-ndjson"}});
}

test("client decodes deltas across transport chunks and awaits a final reply", async () => {
  const deltas=[];
  const result=await readPreviewStream(response(['{"ty','pe":"delta","text":"Hi"}\n',
    '{"type":"done","result":{"reply":"Hi","artifacts":[],"route":[]}}\n']), text=>deltas.push(text));
  assert.deepEqual(deltas,["Hi"]);
  assert.equal(result.reply,"Hi");
});

test("an interrupted reply isn't returned as completed", async () => {
  await assert.rejects(readPreviewStream(response(['{"type":"delta","text":"Hi"}\n']),()=>{}),/interrupted/);
});
