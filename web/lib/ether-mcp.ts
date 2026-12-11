import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { publicConnectors } from "./ether-mcp-catalog.ts";
import { isPublicTopic, RemoteMcpError, remoteMcp, remoteMcpReply } from "./ether-mcp-remote.ts";
import type { PreviewReply } from "./preview-stream";

const repo = "vidit5791/Ether-1";
const source = "https://github.com/" + repo;
const docsRef = "54fb0bc8e3fcd06cd329c657fe3a2e2cda563034";
const docs = { architecture: "docs/ARCHITECTURE.md", qwen: "docs/ETHER-01-QWEN.md" } as const;

export function mcpPreviewEnabled() {
  return process.env.ETHER_ENABLE_READ_ONLY_MCP === "1" &&
    (process.env.VERCEL_ENV === "preview" || (!process.env.VERCEL && process.env.NODE_ENV === "development"));
}

type Connector = (typeof publicConnectors)[number];
type PublicCommand = { kind: "public"; connector: Connector; query: string };
type Command = PublicCommand | { kind: "remote"; connector: (typeof remoteMcp)[number]; query: string } | { kind: "help" } | { kind: "invalid" } | { kind: "builds" } | { kind: "commits" } |
  { kind: "issue"; number: number } | { kind: "docs"; page: keyof typeof docs };
export function parseMcpCommand(message: string): Command | undefined {
  if (!/^\/(?:mcp|github|docs)(?:\s|$)/i.test(message)) return;
  if (message.length > 100 || /[\r\n]/.test(message)) return { kind: "invalid" };
  const match = /^\/mcp[ \t]+([a-z][a-z0-9-]*)(?:[ \t]+(.+))?$/i.exec(message.trim());
  if (match) {
    const connector = publicConnectors.find(entry => entry.id === match[1].toLowerCase());
    if (!connector) {
      const remote = remoteMcp.find(entry => entry.id === match[1].toLowerCase());
      if (!remote) return { kind: "invalid" };
      const query = match[2]?.trim() ?? remote.sample;
      return isPublicTopic(query) ? { kind: "remote", connector: remote, query } : { kind: "invalid" };
    }
    const query = match[2]?.trim() ?? connector.sample;
    if (query.length > 78 || !connector.pattern.test(query)) return { kind: "invalid" };
    return { kind: "public", connector, query };
  }
  const query = message.trim().toLowerCase();
  if (["/mcp", "/github", "/docs"].includes(query)) return { kind: "help" };
  if (query === "/github commits") return { kind: "commits" };
  if (query === "/github builds") return { kind: "builds" };
  const issue = /^\/github issue ([1-9]\d{0,8})$/.exec(query);
  if (issue) return { kind: "issue", number: Number(issue[1]) };
  if (query === "/docs architecture") return { kind: "docs", page: "architecture" };
  if (query === "/docs qwen") return { kind: "docs", page: "qwen" };
  return { kind: "invalid" };
}

type Get = typeof fetch;
type Tool = { name: string; description: string; inputSchema: {
  type: "object"; properties: Record<string, object>; required?: string[]; additionalProperties: false;
} };
const builds: Tool = { name: "recent_builds", description: "Read public workflow status for Ether-1",
  inputSchema: { type: "object", properties: {}, additionalProperties: false } };
const commits: Tool = { name: "recent_commits", description: "Read the latest public Ether-1 commits",
  inputSchema: { type: "object", properties: {}, additionalProperties: false } };
const issue: Tool = { name: "issue_status", description: "Read the public state and title of an Ether-1 issue",
  inputSchema: { type: "object", properties: { number: { type: "integer", minimum: 1, maximum: 999999999 } },
    required: ["number"], additionalProperties: false } };
const doc: Tool = { name: "project_doc", description: "Read a curated Ether-01 project document",
  inputSchema: { type: "object", properties: { page: { type: "string", enum: Object.keys(docs) } },
    required: ["page"], additionalProperties: false } };
const short = (v: unknown, length = 120) => typeof v === "string" ?
  v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, length) : "";
export class McpLookupError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function read(url: string, format: "json" | "text", signal: AbortSignal, get: Get, label = "GitHub") {
  const response = await get(url, { method: "GET", redirect: "error", cache: "no-store", signal,
    headers: { Accept: format === "json" ? (label === "GitHub" ? "application/vnd.github+json" : "application/json") : "text/plain",
      "User-Agent": "Ether-01-read-only-preview" } });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 404) throw new McpLookupError(404, label + " did not find that public item.");
    if ([403, 429].includes(response.status)) throw new McpLookupError(429, label + " is limiting requests. Try again shortly.");
    throw new Error("Public lookup failed");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = "", bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > (label === "GitHub" ? 128 : 256) * 1024) throw new Error("Source exceeds the preview limit");
      result += decoder.decode(chunk.value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  result += decoder.decode();
  return format === "json" ? JSON.parse(result) : result;
}

async function publicMcpReply({ connector, query }: PublicCommand, requestSignal: AbortSignal, get: Get): Promise<PreviewReply> {
  const { id, label, description, pattern } = connector;
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(7000)]);
  const server = new Server({ name: "ether-" + id, version: "1.0.0" }, { capabilities: { tools: {} } });
  const client = new Client({ name: "ether-preview", version: "1.0.0" });
  const lookup: Tool = { name: "lookup", description,
    inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 78 } },
      required: ["query"], additionalProperties: false } };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [lookup] }));
  let upstreamError: McpLookupError | undefined;
  let sourceUrl = "";
  let evidenceFound = false;
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments;
    try {
      if (params.name !== lookup.name || !args || Object.keys(args).length !== 1 ||
        typeof args.query !== "string" || args.query !== query || args.query.length > 78 || !pattern.test(args.query)) {
        return { isError: true, content: [{ type: "text", text: "This lookup is not allowed." }] };
      }
      sourceUrl = connector.endpoint(args.query);
      const payload = await read(sourceUrl, "json", signal, get, label);
      const rows = connector.project(payload, args.query);
      evidenceFound = rows.length > 0;
      return { content: [{ type: "text", text: rows.length ? rows.map(row => "• " + row).join("\n") : "No matching public records." }] };
    } catch (error) {
      if (error instanceof McpLookupError) upstreamError = error;
      return { isError: true, content: [{ type: "text", text: "The public source could not be read." }] };
    }
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport, { signal, timeout: 7000 });
    const listed = await client.listTools(undefined, { signal, timeout: 7000 });
    if (!listed.tools.some(tool => tool.name === lookup.name)) throw new Error("Tool not found");
    const result = await client.callTool({ name: lookup.name, arguments: { query } }, undefined, { signal, timeout: 7000 });
    if (result.isError) throw upstreamError ?? new Error("Lookup failed");
    const parts = result.content;
    const value = Array.isArray(parts) && parts[0]?.type === "text" ? parts[0].text : null;
    if (typeof value !== "string" || !sourceUrl) throw new Error("Invalid lookup result");
    return { reply: label + " · " + query + "\n" + value + "\n\nSource: " + sourceUrl,
      artifacts: [], route: ["MCP · " + label + " (read-only)"], evidenceFound };
  } catch (error) {
    if (error instanceof McpLookupError) throw error;
    throw new McpLookupError(503, label + " is unavailable or the lookup was too large. Try again shortly.");
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

export async function previewMcpReply(command: Command, requestSignal: AbortSignal, get: Get = fetch): Promise<PreviewReply> {
  if (command.kind === "public") return publicMcpReply(command, requestSignal, get);
  if (command.kind === "remote") {
    try { return await remoteMcpReply(command.connector, command.query, requestSignal, get); }
    catch (error) {
      if (error instanceof RemoteMcpError) throw new McpLookupError(error.status, error.message);
      throw error;
    }
  }
  const groups = [...new Set(publicConnectors.map(tool => tool.group))];
  const help = [
    "Read-only MCP: " + (publicConnectors.length + remoteMcp.length + 2) + " connections",
    "Use /mcp <source> <public lookup>. Leave out the lookup to run the sample. Only the lookup is sent to that public service; do not enter private information.",
    "Official remote documentation:\n" + remoteMcp.map(tool => "/mcp " + tool.id + " " + tool.sample + " — " + tool.label).join("\n"),
    "Project:\n/github commits, /github builds, /github issue 12\n/docs architecture, /docs qwen",
    ...groups.map(group => group + ":\n" +
      publicConnectors.filter(tool => tool.group === group).map(tool => "/mcp " + tool.id + " " + tool.sample + " — " + tool.description).join("\n")),
  ].join("\n\n");
  if (command.kind === "help" || command.kind === "invalid") return {
    reply: command.kind === "help" ? help : "That MCP command isn't available.\n\n" + help,
    artifacts: [], route: ["MCP · Command list"],
  };
  const isDocs = command.kind === "docs";
  const label = isDocs ? "Project Docs" : "GitHub";
  const server = new Server({ name: "ether-" + (isDocs ? "docs" : "github"), version: "1.0.0" }, { capabilities: { tools: {} } });
  const client = new Client({ name: "ether-preview", version: "1.0.0" });
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(7500)]);
  const allowed = isDocs ? [doc] : [builds, commits, issue];
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: allowed }));
  let sourceUrl = "";
  let upstreamError: McpLookupError | undefined;
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {};
    try {
      let reply: string;
      if (!isDocs && params.name === builds.name && Object.keys(args).length === 0) {
        const payload = await read("https://api.github.com/repos/" + repo + "/actions/runs?per_page=3", "json", signal, get);
        if (!Array.isArray(payload?.workflow_runs)) throw new Error("Missing workflow runs");
        const runs = payload.workflow_runs.slice(0, 3).flatMap((row: Record<string, unknown> | null) => {
          if (!row || typeof row.id !== "number" || !Number.isSafeInteger(row.id) || row.id < 1) return [];
          return [short(row.name) + " · " + (short(row.conclusion, 35) || short(row.status, 35) || "unknown") +
            " · " + source + "/actions/runs/" + row.id];
        });
        sourceUrl = source + "/actions";
        reply = runs.length ? runs.join("\n") : "No public workflow runs found.";
      } else if (!isDocs && params.name === commits.name && Object.keys(args).length === 0) {
        const payload = await read("https://api.github.com/repos/" + repo + "/commits?per_page=3", "json", signal, get);
        if (!Array.isArray(payload)) throw new Error("Missing commits");
        const rows = payload.slice(0, 3).flatMap(row => {
          if (typeof row?.sha !== "string" || !/^[a-f0-9]{40}$/.test(row.sha)) return [];
          return [row.sha.slice(0, 7) + " · " + short(row.commit?.message?.split?.("\n")[0]) + " · " + source + "/commit/" + row.sha];
        });
        sourceUrl = source;
        reply = rows.length ? rows.join("\n") : "No public commits found.";
      } else if (!isDocs && params.name === issue.name && Object.keys(args).length === 1 &&
        typeof args.number === "number" && Number.isInteger(args.number) && args.number >= 1 && args.number <= 999999999) {
        const row = await read("https://api.github.com/repos/" + repo + "/issues/" + args.number, "json", signal, get);
        if (row?.number !== args.number || typeof row.title !== "string" || row.pull_request) {
          throw new McpLookupError(404, "That number is not a public Ether-01 issue.");
        }
        sourceUrl = source + "/issues/" + args.number;
        reply = "#" + args.number + " · " + short(row.state, 16) + " · " + short(row.title, 160);
      } else if (isDocs && params.name === doc.name && Object.keys(args).length === 1 &&
        (args.page === "architecture" || args.page === "qwen")) {
        const file = docs[args.page];
        const raw = await read("https://raw.githubusercontent.com/" + repo + "/" + docsRef + "/" + file, "text", signal, get);
        if (typeof raw !== "string" || !raw.trim()) throw new Error("Empty doc");
        sourceUrl = source + "/blob/" + docsRef + "/" + file;
        reply = raw.trim().slice(0, 3300);
        if (raw.trim().length > reply.length) reply += "\n\n[Excerpt; see source for full document.]";
      } else return { isError: true, content: [{ type: "text", text: "Tool or arguments are not allowed." }] };
      return { content: [{ type: "text", text: reply }] };
    } catch (error) {
      if (error instanceof McpLookupError) upstreamError = error;
      return { isError: true, content: [{ type: "text", text: "The public source could not be read." }] };
    }
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport, { signal, timeout: 7500 });
    const chosen = command.kind === "builds" ? { name: builds.name, arguments: {} } :
      command.kind === "commits" ? { name: commits.name, arguments: {} } :
      command.kind === "issue" ? { name: issue.name, arguments: { number: command.number } } :
      { name: doc.name, arguments: { page: command.page } };
    const listed = await client.listTools(undefined, { signal, timeout: 7500 });
    if (!listed.tools.some(tool => tool.name === chosen.name)) throw new Error("Tool not found");
    const result = await client.callTool(chosen, undefined, { signal, timeout: 7500 });
    if (result.isError) throw upstreamError ?? new Error("Tool failed");
    const parts = result.content;
    const passage = Array.isArray(parts) && parts[0]?.type === "text" ? parts[0].text : null;
    if (typeof passage !== "string" || !sourceUrl) throw new Error("Invalid tool result");
    const title = isDocs ? "Project Docs · " + command.page : "GitHub · Ether-01";
    return {
      reply: isDocs ? "Found the " + command.page + " document. The source excerpt is in Canvas.\n" + sourceUrl :
        passage + "\n\nSource: " + sourceUrl,
      artifacts: isDocs ? [{ id: crypto.randomUUID(), type: "document", title, content: passage, url: sourceUrl }] : [],
      route: ["MCP · " + label + " (read-only)"],
    };
  } catch (error) {
    if (error instanceof McpLookupError) throw error;
    throw new McpLookupError(503, label + " is unavailable. Try again shortly.");
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
