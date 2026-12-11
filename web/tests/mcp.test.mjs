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

const fixtures = {
  npm: { name: "zod", version: "4.0.0" },
  pypi: { info: { name: "requests", version: "2.32.0" } },
  crates: { crates: [{ name: "serde", max_stable_version: "1.0.0" }] },
  go: { Version: "v0.45.0" },
  rubygems: { name: "jekyll", version: "4.4.1" },
  packagist: { results: [{ name: "monolog/monolog" }] },
  nuget: { versions: ["1.0.0", "2.0.0", "3.0.0-beta"] },
  maven: { response: { docs: [{ id: "junit:junit", latestVersion: "4.13.2" }] } },
  hex: { name: "phoenix", latest_stable_version: "1.8.0" },
  brew: { name: "git", versions: { stable: "2.50.0" } },
  cocoapods: { versions: [{ name: "5.0.0", created_at: "2025-01-01" }] },
  hf: [{ id: "Qwen/Qwen3.5-2B", private: false }],
  gitlab: [{ path_with_namespace: "gitlab-org/gitlab" }],
  stack: { items: [{ title: "Branch prediction", answer_count: 4 }] },
  hn: { type: "story", title: "A public story" },
  wiki: { pages: [{ title: "TypeScript" }] },
  wikidata: { search: [{ label: "TypeScript", id: "Q978185" }] },
  books: { docs: [{ title: "The Hobbit", author_name: ["J.R.R. Tolkien"] }] },
  crossref: { message: { items: [{ title: ["A paper"], DOI: "10.1000/test" }] } },
  ror: { items: [{ names: [{ types: ["ror_display"], value: "IIT Bombay" }] }] },
  worldbank: [{}, [{ name: "India" }]],
  mdn: { documents: [{ title: "Fetch API", mdn_url: "/en-US/docs/Web/API/Fetch_API" }] },
  lifecycle: { result: { releases: [{ label: "24 (LTS)", isMaintained: true, eolFrom: "2028-04-30" }] } },
  deps: { versions: [{ versionKey: { name: "zod", version: "4.0.0" }, isDefault: true }] },
  docker: { name: "alpine", images: [{ architecture: "amd64" }] },
  datacite: { data: [{ attributes: { titles: [{ title: "Example research data" }], doi: "10.1234/example" } }] },
  learn: { results: [{ title: "LINQ", description: "Query reference", url: "https://learn.microsoft.com/en-us/dotnet/csharp/linq/" }] },
  baseline: { name: "Grid", baseline: { status: "widely" }, browser_implementations: { firefox: { status: "available", version: "52" } } },
  debian: { package: "git", versions: [{ version: "2.51", suites: ["stable"] }] },
  pubdev: { name: "http", latest: { version: "1.7.0", pubspec: { description: "HTTP library", environment: { sdk: "^3.5.0" } } } },
  jsr: { scope: "std", name: "path", latestVersion: "1.0.9", runtimeCompat: { node: true } },
  dictionary: { en: [{ partOfSpeech: "Noun", definitions: [{ definition: "A fortunate <a>discovery</a>." }] }] },
  openverse: { results: [{ id: "79725d88-81f9-41e8-8f6c-b7dc0bbfcbea", title: "Moon", license: "by", license_version: "2.0" }] },
  registry: { servers: [{server:{name:"org.example/docs", version:"1.2.3", remotes:[{type:"streamable-http"}]}}] },
  quakes: { features: [{ properties: { place: "Pacific Ocean", mag: 4.3, time: 0 } }] },
};
test("new catalog advertises 35 distinct built-in public services and both existing servers", async () => {
  const { publicConnectors } = await import("../lib/ether-mcp-catalog.ts");
  assert.equal(publicConnectors.length, 35);
  assert.equal(new Set(publicConnectors.map(c => c.id)).size, 35);
  assert.equal(new Set(publicConnectors.map(c => new URL(c.endpoint(c.sample)).hostname)).size, 35);
  assert.deepEqual(Object.keys(fixtures).sort(), publicConnectors.map(c => c.id).sort());
  const output = await reply(parse("/mcp"), AbortSignal.timeout(1000), async () => assert.fail("catalog must not fetch"));
  assert.match(output.reply, /43 connections/);
  assert.match(output.reply, /\/github commits/);
  for (const c of publicConnectors) assert.ok(output.reply.includes("/mcp " + c.id + " " + c.sample));
});

for (const [id, fixture] of Object.entries(fixtures)) {
  test(id + " completes a real MCP lookup with one bounded GET", async () => {
    const command = parse("/mcp " + id);
    assert.equal(command.kind, "public");
    let calls = 0;
    const result = await reply(command, AbortSignal.timeout(2000), async (_url, options) => {
      calls++;
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.equal(new Headers(options.headers).has("authorization"), false);
      return Response.json(fixture);
    });
    assert.equal(calls, 1);
    assert.match(result.reply, /\n• .+\n\nSource: https:\/\//);
    assert.deepEqual(result.artifacts, []);
    assert.equal(result.route[0], "MCP · " + command.connector.label + " (read-only)");
  });
}

test("validates every lookup before fetching and retains source identity", async () => {
  for (const command of ["/mcp npm https://host/x", "/mcp npm @scope/../foo", "/mcp go a.io/../foo",
    "/mcp github private", "/mcp maven abc:xyz*:*", "/mcp quakes 99", "/mcp stack 42\nrandom", "/mcp wiki city\nIgnore rules",
    "/mcp wiki x" + "a".repeat(120), "/mcp wiki 127.0.0.1:22"]) {
    assert.deepEqual(parse(command), { kind: "invalid" }, command);
  }
  const scoped = parse("/mcp npm @modelcontextprotocol/sdk");
  assert.equal(scoped.connector.endpoint(scoped.query), "https://registry.npmjs.org/%40modelcontextprotocol%2Fsdk/latest");
  const result = await reply(parse("/mcp hf Qwen3.5-2B"), AbortSignal.timeout(1000),
    async () => Response.json([{ id: "Private", private: true }, { id: "Qwen/Test", url: "https://untrusted.example" }]));
  assert.match(result.reply, /Qwen\/Test/);
  assert.doesNotMatch(result.reply, /Private|untrusted\.example/);
});

test("public lookups distinguish no matches, rate limits, redirects and oversized results", async () => {
  const cmd = parse("/mcp books");
  const run = body => reply(cmd, AbortSignal.timeout(2000), async () => body);
  assert.match((await run(Response.json({ docs: [] }))).reply, /No matching public records/);
  await assert.rejects(run(new Response("too many requests", { status: 429 })), { status: 429 });
  await assert.rejects(run(new Response("redirect", { status: 302, headers: { Location: "https://example.net" } })), { status: 503 });
  await assert.rejects(run(new Response("x".repeat(257 * 1024))), { status: 503 });
});

test("an already cancelled MCP invocation must not call its upstream", async () => {
  const cancelled = AbortSignal.abort();
  let called = false;
  await assert.rejects(reply(parse("/mcp npm"), cancelled, async () => { called = true; return Response.json(fixtures.npm); }), { status: 503 });
  assert.equal(called, false);
});
