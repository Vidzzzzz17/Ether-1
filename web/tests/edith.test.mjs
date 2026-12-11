import assert from "node:assert/strict";
import test from "node:test";
import { edithBody, isEdithRequest, isPublicToolRequest, publicToolTrace, toEdithMessage } from "../lib/edith-commands.ts";
import { planAgent, researchTopic } from "../lib/edith-agent.ts";

test("Edith is a distinct tool workspace without changing ordinary Ether prompts",()=>{
  assert.equal(toEdithMessage("research CSS grid"),"/edith research CSS grid");
  assert.equal(toEdithMessage("/mcp"),"/mcp");
  assert.equal(toEdithMessage("/agent research CSS grid"),"/agent research CSS grid");
  assert.equal(isPublicToolRequest("Explain stacks and queues"),false);
  assert.equal(isPublicToolRequest("/edith who are you"),true);
  assert.equal(isEdithRequest("/edith-not-a-command"),false);
  assert.equal(edithBody("/edith who are you"),"who are you");
  assert.equal(researchTopic("/edith research CSS grid"),"CSS grid");
  assert.deepEqual(planAgent("/edith check CSS grid compatibility"),planAgent("/agent check CSS grid compatibility"));
  assert.equal(publicToolTrace("Edith 1 · Built-in identity"),true);
  assert.equal(publicToolTrace("Server inference · Ether-01"),false);
});
