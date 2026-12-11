import assert from "node:assert/strict";
import test from "node:test";
import { isAgentRequest, planAgent, runAgent } from "../lib/edith-agent.ts";
import { McpLookupError, previewMcpReply } from "../lib/ether-mcp.ts";

test("plain-English requests select only named MCP commands", () => {
  assert.equal(isAgentRequest("find zod on npm"), false);
  const lookup = planAgent("/agent find fetch on MDN and look up zod on npm");
  assert.equal(lookup.mode, "parallel");
  assert.deepEqual(lookup.steps.map(x => x.key), ["/mcp mdn fetch", "/mcp npm zod"]);
  const compare = planAgent("/agent compare Node.js and Python support dates?");
  assert.deepEqual(compare.steps.map(x => x.key), ["/mcp lifecycle nodejs", "/mcp lifecycle python"]);
  const project = planAgent("/agent check the latest commits then show the architecture");
  assert.equal(project.mode, "sequence");
  assert.deepEqual(project.steps.map(x=>x.key), ["/github commits", "/docs architecture"]);
});

test("malformed plans fail closed, even with one valid step", async () => {
  for (const request of ["/agent look up zod on npm then send an email", "/agent find 1 on 127.0.0.1",
    "/agent find https://example.com on npm", "/agent find ../../a on Docker Hub", "/agent check Python support dates\nfind zod on npm",
    "/agent find a on npm then find b on npm then find c on npm then find d on npm",
    "/agent compare Python and Python support dates", "/agent"]) {
    const plan = planAgent(request);
    assert.equal(plan, undefined, request);
    const output = await runAgent(plan, AbortSignal.timeout(500), undefined, () => assert.fail("must not make any calls"));
    assert.deepEqual(output.route, ["Agent · No tools called"]);
  }
});

test("real MCP transport runs two parallel lookups; a failure preserves successful evidence", async () => {
  const progress = [];
  const called = [];
  const plan = planAgent("/agent find fetch on MDN and look up zod on npm");
  const answer = await runAgent(plan, AbortSignal.timeout(2000), text => progress.push(text),
    (command, signal) => previewMcpReply(command, signal, async (url, options) => {
      called.push(url);
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      if (url.startsWith("https://developer.mozilla.org/")) return Response.json({documents:[{title:"Fetch API",summary:"Browser API"}]});
      return new Response(null,{status:429});
    }));
  assert.equal(called.length, 2);
  assert.match(progress[0], /MDN Web Docs, npm/);
  assert.match(answer.reply,/1 of 2 public lookups returned evidence/);
  assert.match(answer.reply,/Fetch API/);
  assert.match(answer.reply,/npm is limiting requests/);
  assert.deepEqual(answer.route,["Agent · 1/2 read-only lookups","MCP · MDN Web Docs (read-only)"]);
});

test("ordered lookups preserve order; cancellation prevents subsequent calls", async () => {
  const controller = new AbortController();
  const plan = planAgent("/agent check the latest commits then show the architecture");
  const start = [];
  const result = await runAgent(plan, controller.signal, undefined, async cmd => {
    start.push(cmd.kind);
    controller.abort();
    throw new McpLookupError(503,"Interrupted lookup");
  });
  assert.deepEqual(start, ["commits"]);
  assert.match(result.reply,/Stopped before this lookup/);
});

test("browser compatibility recipe combines Baseline data and MDN docs", () => {
  const p = planAgent("/agent check CSS grid compatibility");
  assert.equal(p.mode, "parallel");
  assert.deepEqual(p.steps.map(x => x.key), ["/mcp baseline grid", "/mcp mdn CSS grid"]);
  assert.equal(planAgent("/agent check https://evil.example compatibility"), undefined);
  assert.deepEqual(planAgent("/agent find LINQ on Microsoft Learn and look up @std/path on JSR").steps.map(x => x.key),
    ["/mcp learn LINQ", "/mcp jsr @std/path"]);
});

test("Agent infers a docs provider from the technical goal rather than making the user name a tool", () => {
  assert.equal(planAgent("/agent how do I configure Workers KV bindings?").steps[0].key,
    "/mcp cf-docs configure Workers KV bindings");
  const p = planAgent("/agent how do I configure Azure App Service deployment slots?");
  assert.equal(p.mode,"fallback");
  assert.deepEqual(p.steps.map(x=>x.command.connector.id),["ms-docs","learn"]);
  assert.equal(planAgent("/agent how do I compare Azure and AWS storage?"),undefined);
  assert.equal(planAgent("/agent how do I configure AWS with this password?"),undefined);
  assert.equal(planAgent("/agent how do I configure AWS and then write an email?"),undefined);
  assert.equal(planAgent("/agent evaluate the npm package zod").steps.length,2);
});

test("Agent uses a fixed fallback only when the primary produces no evidence", async () => {
  const p = planAgent("/agent how do I configure Azure App Service deployment slots?");
  const picked = [];
  const visible = await runAgent(p,AbortSignal.timeout(2000),undefined,async cmd => {
    picked.push([cmd.connector.id,cmd.query]);
    return cmd.connector.id === "ms-docs"
      ? {reply:"No results. Visit https://example.net",artifacts:[],route:[],evidenceFound:false}
      : {reply:"Public references",artifacts:[],route:[],evidenceFound:true};
  });
  assert.deepEqual(picked,[["ms-docs","configure Azure App Service deployment slots"],
    ["learn","configure Azure App Service deployment slots"]]);
  assert.match(visible.route[0], /1\/2/);
  picked.length=0;
  await runAgent(p,AbortSignal.timeout(2000),undefined,async cmd => {
    picked.push(cmd.connector.id);
    return {reply:"Found docs",artifacts:[],route:[],evidenceFound:true};
  });
  assert.deepEqual(picked,["ms-docs"]);
});
