import assert from "node:assert/strict";
import test from "node:test";
import { parseMcpCommand as parse, previewMcpReply as reply, mcpPreviewEnabled } from "../lib/ether-mcp.ts";

const signal = AbortSignal.timeout(4000);
test("only accepts fixed read commands, never URLs, paths, writes, or multiline requests", () => {
  assert.equal(parse("How did the build go?"), undefined);
  assert.deepEqual(parse("/github issue 42"), { kind: "issue", number: 42 });
  for (const query of ["/github merge 42","/docs ../.env","/docs https://example.com",
    "/github builds https://example.com","/github issue -1","/github issue 2\n/new","/github issue 99999999999"]) {
    assert.deepEqual(parse(query), { kind: "invalid" });
  }
});
test("production refuses the opt-in flag", () => {
  const previous = { ...process.env };
  try {
    process.env.ETHER_ENABLE_READ_ONLY_MCP="1";
    process.env.VERCEL_ENV="production";
    process.env.VERCEL="1";
    assert.equal(mcpPreviewEnabled(), false);
    process.env.VERCEL_ENV="preview";
    assert.equal(mcpPreviewEnabled(), true);
  } finally {
    for (const key of ["ETHER_ENABLE_READ_ONLY_MCP","VERCEL_ENV","VERCEL"]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
test("real MCP handshake, tool discovery and read-only workflow call return checked source", async () => {
  const output=await reply(parse("/github builds"),signal,async (url, options) => {
    assert.equal(url,"https://api.github.com/repos/vidit5791/Ether-1/actions/runs?per_page=3");
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(new Headers(options.headers).has("authorization"),false);
    return Response.json({workflow_runs:[{id:72,name:"Checks",conclusion:"success",html_url:"https://example.com/untrusted"}]});
  });
  assert.match(output.reply,/Checks · success · https:\/\/github\.com\/vidit5791\/Ether-1\/actions\/runs\/72/);
  assert.equal(output.reply.includes("example.com"),false);
  assert.deepEqual(output.route,["MCP · GitHub (read-only)"]);
});
test("independent docs MCP serves a pinned public excerpt without invoking a provider", async () => {
  const output=await reply(parse("/docs qwen"),signal,async url => {
    assert.match(url,/^https:\/\/raw\.githubusercontent\.com\/vidit5791\/Ether-1\/[a-f0-9]{40}\/docs\/ETHER-01-QWEN\.md$/);
    return new Response("# Qwen\nTest source");
  });
  assert.equal(output.artifacts[0].content,"# Qwen\nTest source");
  assert.deepEqual(output.route,["MCP · Project Docs (read-only)"]);
});
test("upstream errors stay explicit; pull requests cannot pass as issues", async () => {
  await assert.rejects(reply(parse("/github issue 3"),signal,async () =>
    Response.json({number:3,title:"This is a PR",pull_request:{}})),{status:404});
  await assert.rejects(reply(parse("/github builds"),signal,async () =>
    new Response("limit",{status:429})),{status:429});
  await assert.rejects(reply(parse("/docs architecture"),signal,async () =>
    new Response("x".repeat(129*1024))),{status:503});
});

test("commit lookup returns only checked fixed-repository links", async () => {
  const sha = "a".repeat(40);
  const output = await reply(parse("/github commits"), signal, async url => {
    assert.equal(url, "https://api.github.com/repos/vidit5791/Ether-1/commits?per_page=3");
    return Response.json([{sha, commit:{message:"Ship the preview"}},{sha:"../../etc/passwd"}]);
  });
  assert.match(output.reply, /Ship the preview/);
  assert.equal(output.reply.includes("passwd"), false);
});
