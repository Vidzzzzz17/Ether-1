import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { PreviewReply } from "./preview-stream";

type PublicRemote = {
  id: string; label: string; endpoint: string; tool: string; sample: string;
  documentation: string; links: readonly string[];
  arguments: (query: string) => Record<string, string | number>;
};

// Maintainers add reviewed public vendors here. Data returned by a server
// cannot register tools, change an endpoint, or trigger another command.
export const remoteMcp: readonly PublicRemote[] = [
  { id: "openai-docs", label: "OpenAI Docs", endpoint: "https://developers.openai.com/mcp",
    tool: "search_openai_docs", sample: "Responses API streaming events",
    documentation: "https://developers.openai.com/learn/docs-mcp",
    links: ["developers.openai.com", "platform.openai.com", "learn.chatgpt.com"],
    arguments: query => ({ query, limit: 3 }) },
  { id: "cf-docs", label: "Cloudflare Docs", endpoint: "https://docs.mcp.cloudflare.com/mcp",
    tool: "search_cloudflare_documentation", sample: "Workers KV bindings",
    documentation: "https://developers.cloudflare.com/", links: ["developers.cloudflare.com"],
    arguments: query => ({ query }) },
  { id: "astro-docs", label: "Astro Docs", endpoint: "https://mcp.docs.astro.build/mcp",
    tool: "search_astro_docs", sample: "content collections",
    documentation: "https://docs.astro.build/guides/build-with-ai/", links: ["docs.astro.build"],
    arguments: query => ({ query }) },
  { id: "ms-docs", label: "Microsoft Learn MCP", endpoint: "https://learn.microsoft.com/api/mcp",
    tool: "microsoft_docs_search", sample: "Azure App Service deployment slots",
    documentation: "https://learn.microsoft.com/en-us/training/support/mcp", links: ["learn.microsoft.com"],
    arguments: query => ({ query }) },
  { id: "aws-docs", label: "AWS Knowledge", endpoint: "https://knowledge-mcp.global.api.aws/",
    tool: "aws___search_documentation", sample: "AWS Lambda environment variables",
    documentation: "https://docs.aws.amazon.com/", links: ["docs.aws.amazon.com", "aws.amazon.com", "repost.aws"],
    arguments: query => ({ search_phrase: query, limit: 3 }) },
  { id: "next-docs", label: "Context7 · Next.js", endpoint: "https://mcp.context7.com/mcp",
    tool: "query-docs", sample: "App Router route handlers",
    documentation: "https://context7.com/vercel/next.js", links: ["context7.com", "nextjs.org", "github.com"],
    arguments: query => ({ libraryId: "/vercel/next.js", query }) },
];

export const isPublicTopic = (query: string) =>
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'’()/&+,-]{0,76}$/u.test(query) &&
  !/\b(?:password|passphrase|api[ _-]?key|private[ _-]?key|access[ _-]?token|bearer|secret)\b/i.test(query) &&
  !/\b(?:sk-|gh[pousr]_|github_pat_|AKIA[A-Z0-9]{8,}|AIza)/.test(query);

export class RemoteMcpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const clean = (value: unknown, limit = 180) => typeof value === "string" ?
  value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").trim().slice(0, limit) : "";
type Hit = { url: string; title: string; excerpt: string };

function citations(result: unknown, entry: PublicRemote): Hit[] {
  const hits = new Map<string, Hit>();
  const record = (target: unknown, rawTitle?: unknown, text?: unknown) => {
    if (typeof target !== "string" || target.length > 420 || hits.size >= 3) return;
    try {
      const u = new URL(target);
      if (u.protocol !== "https:" || u.username || u.password || u.port || !entry.links.includes(u.hostname)) return;
      if (u.hostname === "github.com" && !/^\/vercel\/next\.js(?:\/|$)/.test(u.pathname)) return;
      u.search = "";
      const link = u.href;
      const title = clean(rawTitle), excerpt = clean(text, 120);
      if (!hits.has(link) || title || excerpt) hits.set(link, { url: link, title, excerpt });
    } catch { /* Not a permitted citation. */ }
  };
  let steps = 0;
  const scan = (value: unknown, depth: number) => {
    if (depth > 8 || ++steps > 350 || hits.size >= 3) return;
    if (typeof value === "string") {
      const text = value.slice(0, 100000);
      if (/^\s*[\[{]/.test(text)) {
        try { scan(JSON.parse(text), depth + 1); return; } catch { /* Non-JSON text; use labels only. */ }
      }
      for (const match of text.matchAll(/<url>(https:\/\/[^<>]+)<\/url>\s*<title>([^<>]*)<\/title>/gi)) record(match[1], match[2]);
      for (const match of text.slice(0, 16000).matchAll(/https:\/\/[^\s)\""'<>,\]}]+/g)) record(match[0]);
    } else if (Array.isArray(value)) {
      for (const child of value.slice(0, 20)) scan(child, depth + 1);
    } else if (value && typeof value === "object") {
      const row = value as Record<string, unknown>;
      record(row.url ?? row.link ?? row.href ?? row.source_url ?? row.sourceUrl ?? row.contentUrl ?? row.uri,
        row.title ?? row.name, row.excerpt ?? row.snippet ?? row.description ?? row.context ?? (typeof row.content === "string" ? row.content : undefined));
      // Only display text from results and never consume embedded instructions/actions.
      for (const key of ["hits", "results", "content", "structuredContent", "text", "documents", "data", "items", "result", "search_results"]) {
        scan(row[key], depth + 1);
      }
    }
  };
  scan(result, 0);
  return [...hits.values()];
}

// Cap bytes before the SDK parses JSON or SSE. The read is also bound to the
// enclosing AbortSignal passed into the fetch. No redirect, OAuth or retry.
export async function remoteMcpReply(entry: PublicRemote, query: string, caller: AbortSignal,
    get: typeof fetch = fetch): Promise<PreviewReply> {
  if (!remoteMcp.includes(entry) || !isPublicTopic(query)) throw new RemoteMcpError(400, "Use a short public documentation topic.");
  const endpoint = new URL(entry.endpoint);
  const args = entry.arguments(query);
  const signal = AbortSignal.any([caller, AbortSignal.timeout(19_000)]);
  let requests = 0, bytes = 0;
  try {
    signal.throwIfAborted();
    const transport = new StreamableHTTPClientTransport(endpoint, {
      reconnectionOptions: { initialReconnectionDelay: 400, maxReconnectionDelay: 400, reconnectionDelayGrowFactor: 1, maxRetries: 0 },
      requestInit: { redirect: "error" },
      fetch: async (resource, options) => {
        const actual = typeof resource === "string" ? resource : resource.href;
        const method = options?.method ?? "GET";
        if (actual !== endpoint.href) throw new Error("Unapproved endpoint");
        if (method === "GET") return new Response(null, { status: 405 }); // no unsolicited event stream
        if (++requests > 6 || !["POST", "DELETE"].includes(method)) throw new Error("Unapproved transport request");
        if (method === "POST") {
          if (typeof options?.body !== "string") throw new Error("Invalid request body");
          const envelope = JSON.parse(options.body);
          if (!["initialize", "notifications/initialized", "tools/list", "tools/call"].includes(envelope?.method))
            throw new Error("Unapproved protocol operation");
          if (envelope.method === "tools/call" &&
              (envelope.params?.name !== entry.tool || JSON.stringify(envelope.params?.arguments) !== JSON.stringify(args)))
            throw new Error("Unapproved remote tool");
        }
        const headers = new Headers(options?.headers);
        headers.delete("Authorization");
        headers.delete("Cookie");
        const response = await get(endpoint, { ...options, headers, credentials: "omit", redirect: "error",
          signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal, cache: "no-store" });
        if (response.status === 429) {
          await response.body?.cancel();
          throw new RemoteMcpError(429, entry.label + " is limiting requests. Try again shortly.");
        }
        if (!response.body) return response;
        const capped = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > 384 * 1024) throw new Error("MCP response exceeded the byte budget");
            controller.enqueue(chunk);
          },
        }));
        return new Response(capped, { status: response.status, statusText: response.statusText, headers: response.headers });
      },
    });
    const client = new Client({ name: "ether-01-docs-preview", version: "1.0.0" });
    try {
      await client.connect(transport, { signal, timeout: 19000 });
      const listed = await client.listTools(undefined, { signal, timeout: 19000 });
      const match = listed.tools.find(tool => tool.name === entry.tool);
      if (!match || match.annotations?.readOnlyHint === false || match.annotations?.destructiveHint === true)
        throw new Error("Approved documentation tool not advertised");
      const result = await client.callTool({ name: entry.tool, arguments: args }, undefined, { signal, timeout: 19000 });
      if (result.isError) throw new Error("Remote lookup failed");
      const hits = citations({ structuredContent: result.structuredContent, content: result.content }, entry);
      return {
        reply: entry.label + " · " + query + "\n" + (hits.length ? hits.map(x =>
          "• " + (x.title ? x.title + " · " : "") + x.url + (x.excerpt ? "\n  " + x.excerpt : "")).join("\n") :
          "No matching public documentation links were returned.") + "\n\nSource: " + entry.documentation,
        artifacts: [], route: ["MCP · " + entry.label + " (official, read-only)"], evidenceFound: hits.length > 0,
      };
    } finally {
      if (transport.sessionId && !signal.aborted) await transport.terminateSession().catch(() => {});
      await client.close();
    }
  } catch (error) {
    if (error instanceof RemoteMcpError) throw error;
    throw new RemoteMcpError(503, entry.label + " did not return a verified documentation result. Try again shortly.");
  }
}
