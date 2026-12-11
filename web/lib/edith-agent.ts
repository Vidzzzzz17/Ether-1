import { edithBody, isEdithRequest } from "./edith-commands.ts";
import { executeHarness, makeStep as step } from "./edith-harness.ts";
import type { AgentEvent, AgentPlan, AgentStep as Step } from "./edith-harness.ts";
import { previewMcpReply } from "./ether-mcp.ts";
import { isPublicTopic } from "./ether-mcp-remote.ts";
import type { PreviewReply } from "./preview-stream";

const help = [
  "Edith 1 runs up to three read-only public lookups. It doesn't use private accounts or run code.",
  "Try: /edith compare Node.js and Python support dates",
  "Try: /edith check CSS grid compatibility",
  "Try: /edith find fetch on MDN and look up zod on npm",
  "Try: /edith check the latest commits then show the architecture",
  "Try: /edith how do I configure Azure App Service deployment slots?",
  "Try: /edith evaluate the npm package zod",
  "Try: /edith research CSS container queries",
  "Edith 1 selects sources for supported tasks. Use public search terms only; type /mcp to browse sources.",
].join("\n");

export const isAgentRequest = isEdithRequest;
const aliases: [string, RegExp][] = [
  ["mdn", /^(?:mdn(?: web docs)?)$/i], ["npm", /^npm$/i], ["pypi", /^pypi$/i],
  ["crates", /^crates(?:\.io)?$/i], ["maven", /^maven(?: central)?$/i],
  ["nuget", /^nuget$/i], ["brew", /^homebrew$/i], ["docker", /^docker(?: hub)?$/i],
  ["deps", /^deps\.dev$/i], ["lifecycle", /^endoflife\.date$/i],
  ["hf", /^hugging face$/i], ["wiki", /^wikipedia$/i], ["crossref", /^crossref$/i],
  ["datacite", /^datacite$/i], ["books", /^open library$/i],
  ["learn", /^microsoft learn$/i], ["baseline", /^(?:web platform status|baseline)$/i],
  ["debian", /^debian(?: sources)?$/i], ["pubdev", /^pub\.dev$/i], ["jsr", /^jsr$/i],
  ["dictionary", /^wiktionary$/i], ["openverse", /^openverse$/i],
  ["openai-docs", /^openai(?: docs)?$/i], ["astro-docs", /^astro(?: docs)?$/i],
  ["cf-docs", /^cloudflare(?: docs)?$/i], ["aws-docs", /^(?:aws|aws knowledge|aws docs)$/i],
  ["ms-docs", /^microsoft learn mcp$/i], ["next-docs", /^context7$/i],
  ["registry", /^(?:mcp registry|official mcp registry)$/i],
];
const products = new Map([["node.js", "nodejs"], ["nodejs", "nodejs"], ["node", "nodejs"],
  ["python", "python"], ["ruby", "ruby"], ["go", "go"], ["php", "php"], ["java", "java"],
  ["postgresql", "postgresql"], ["postgres", "postgresql"]]);
const lifecycle = (value: string) => {
  const product = products.get(value.trim().toLowerCase());
  return product ? step("/mcp lifecycle " + product) : undefined;
};
function clause(value: string): Step | undefined {
  const text = value.trim();
  if (/^(?:check|show|list|find) (?:our |the )?(?:latest |recent )?(?:ether-01 )?commits$/i.test(text)) return step("/github commits");
  if (/^(?:check|show|list) (?:our |the )?(?:latest |recent )?(?:ether-01 )?(?:builds|workflow status)$/i.test(text)) return step("/github builds");
  const issue = /^(?:check|show|find) (?:ether-01 )?(?:github )?issue #?([1-9][0-9]{0,8})$/i.exec(text);
  if (issue) return step("/github issue " + issue[1]);
  const docs = /^(?:show|read|find) (?:our |the )?(?:ether-01 )?(architecture|qwen)(?: doc(?:s|ument)?)?$/i.exec(text);
  if (docs) return step("/docs " + docs[1].toLowerCase());

  const support = /^(?:check|show|look up) (.+?) support dates$/i.exec(text);
  if (support) return lifecycle(support[1]);
  const lookup = /^(?:find|look up|check|search for|show) (.{1,78}?) (?:on|in|from) (.{1,25})$/i.exec(text);
  if (!lookup) return;
  const alias = aliases.find(([, matcher]) => matcher.test(lookup[2]))?.[0];
  return alias ? step("/mcp " + alias + " " + lookup[1]) : undefined;
}

function inferredPlan(body: string): AgentPlan | undefined {
  const use = (mode: AgentPlan["mode"], keys: string[]): AgentPlan | undefined => {
    const selected = keys.map(step);
    return selected.every(Boolean) ? { mode, steps: selected as Step[] } : undefined;
  };
  const packageReview = /^(?:(?:evaluate|check|inspect) (?:the )?npm package |what should i know about the npm package )(@?[a-z0-9][a-z0-9._\/-]{0,55})$/i.exec(body);
  if (packageReview) return use("parallel", ["/mcp npm " + packageReview[1], "/mcp deps " + packageReview[1]]);
  if (/^what (?:changed|is new) in ether-01$/i.test(body)) return use("parallel", ["/github commits", "/github builds"]);
  const question = /^(?:how (?:do i|can i|does|to) |where (?:can i|do i) |what (?:is|are) |explain )(.{2,76})$/i.exec(body);
  if (!question) return;
  const subject = question[1];
  const preferred = [
    { key: "ms-docs", match: /\b(?:azure|asp\.net|linq|powershell|dotnet|microsoft graph)\b/i, fallback: "learn" },
    { key: "cf-docs", match: /\b(?:cloudflare|wrangler|workers kv|durable objects)\b/i },
    { key: "aws-docs", match: /\b(?:aws|amazon s3|amazon ec2|amazon bedrock)\b/i },
    { key: "astro-docs", match: /\bastro\b/i },
    { key: "openai-docs", match: /\b(?:openai|responses api)\b/i },
    { key: "next-docs", match: /\b(?:next\.js|app router)\b/i },
  ].filter(source => source.match.test(subject));
  // Mixed products need an explicit compare/lookup rather than guessing intent.
  if (preferred.length !== 1) return;
  const provider = preferred[0];
  return use(provider.fallback ? "fallback" : "parallel",
    ["/mcp " + provider.key + " " + subject, ...(provider.fallback ? ["/mcp " + provider.fallback + " " + subject] : [])]);
}

export function planAgent(message: string): AgentPlan | undefined {
  if (!isAgentRequest(message) || message.length > 330 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(message)) return;
  const body = edithBody(message).trim().replace(/[?!]+$/, "");
  let mode: AgentPlan["mode"] = "parallel";
  let found: (Step | undefined)[];
  const comparison = /^compare (.+?) (?:and|vs\.?|with) (.+?) support dates$/i.exec(body);
  const compatibility = /^check (.{1,55}?) compatibility$/i.exec(body);
  if (compatibility) {
    const name = compatibility[1].trim();
    const key = name.toLowerCase().replace(/^css /, "").replace(/ +/g, "-");
    found = [step("/mcp baseline " + key), step("/mcp mdn " + name)];
  } else if (comparison) {
    found = [lifecycle(comparison[1]), lifecycle(comparison[2])];
    if (found[0]?.key === found[1]?.key) return;
  } else {
    const hasSequence = / (?:and )?then /i.test(body);
    mode = hasSequence ? "sequence" : "parallel";
    const sections = body.split(hasSequence ? / (?:and )?then /i : / and (?=(?:find|look up|check|search for|show|read|list) )/i);
    if (sections.length > 3) return;
    found = sections.map(clause);
  }
  if (!found.length || found.some(x => !x)) {
    // Never fall back to a partial interpretation of a multi-action request.
    return / (?:and |or )?(?:then|send|write|delete|execute|run) /i.test(body) ? undefined : inferredPlan(body);
  }
  const steps = [...new Map((found as Step[]).map(x => [x.key, x])).values()];
  return { mode, steps };
}

const researchWorkflows = ["web", "papers", "azure", "cloudflare", "aws", "astro", "openai", "nextjs"] as const;
type Workflow = typeof researchWorkflows[number];
export type AgentPlanner = (topic: string, signal: AbortSignal) => Promise<string>;

export function researchTopic(message: string): string | undefined {
  if (!isEdithRequest(message)) return;
  const topic = /^research (.{2,77})$/i.exec(edithBody(message))?.[1].trim();
  if (!topic || !isPublicTopic(topic)) return;
  return topic;
}

function defaultWorkflow(topic: string): Workflow {
  const matches: [Workflow, RegExp][] = [
    ["azure", /\b(?:azure|linq|powershell|asp\.net|microsoft graph)\b/i],
    ["cloudflare", /\b(?:cloudflare|wrangler|workers kv|durable objects)\b/i],
    ["aws", /\b(?:aws|amazon s3|amazon ec2)\b/i],
    ["astro", /\bastro\b/i], ["openai", /\b(?:openai|responses api)\b/i],
    ["nextjs", /\b(?:next\.js|app router)\b/i],
    ["web", /\b(?:css|html|javascript|web api|browser)\b/i],
  ];
  return matches.find(([, pattern]) => pattern.test(topic))?.[0] ?? "papers";
}

function researchPlan(topic: string, choice: Workflow): AgentPlan | undefined {
  const table: Record<Workflow, [AgentPlan["mode"], ...string[]]> = {
    web: ["coverage", "mdn", "wiki", "books"],
    papers: ["coverage", "crossref", "datacite", "wiki"],
    azure: ["fallback", "ms-docs", "learn"],
    cloudflare: ["parallel", "cf-docs"],
    aws: ["parallel", "aws-docs"],
    astro: ["parallel", "astro-docs"],
    openai: ["parallel", "openai-docs"],
    nextjs: ["parallel", "next-docs"],
  };
  const [mode,...ids] = table[choice];
  const steps = ids.map(id => step("/mcp " + id + " " + topic));
  return steps.every(Boolean) ? { mode, steps: steps as Step[] } : undefined;
}

export function parsePlannerChoice(raw: string): Workflow | undefined {
  if (typeof raw !== "string" || raw.length > 160) return;
  try {
    const cleaned = raw.trim().replace(/^```json\s*([\s\S]*?)\s*```$/i, "$1");
    const value = JSON.parse(cleaned);
    if (value && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).length === 1 && researchWorkflows.includes(value.workflow)) return value.workflow;
  } catch { /* Not a valid recipe choice. */ }
}

export async function planResearch(topic: string, caller: AbortSignal, planner?: AgentPlanner,
    progress: (status: string) => void = () => {}): Promise<{plan?: AgentPlan; mode:"qwen"|"built-in"}> {
  if (caller.aborted || !isPublicTopic(topic)) return {mode:"built-in"};
  let selected: Workflow | undefined;
  if (planner) {
    progress("Asking the configured Qwen planner to choose a read-only workflow…");
    const deadline = AbortSignal.any([caller, AbortSignal.timeout(6000)]);
    try {
      // Never wait on a planner after its deadline, even if an implementation
      // ignores cancellation. Its late return cannot launch any tools.
      const stopped = new Promise<never>((_, reject) => deadline.addEventListener("abort", () => reject(deadline.reason), {once:true}));
      selected = parsePlannerChoice(await Promise.race([planner(topic, deadline), stopped]));
    } catch { /* A failed or invalid model plan can only use the fixed policy below. */ }
  }
  if (caller.aborted) return {mode:"built-in"};
  return { plan: researchPlan(topic, selected ?? defaultWorkflow(topic)), mode:selected?"qwen":"built-in" };
}

type Runner = typeof previewMcpReply;
export async function runAgent(plan: AgentPlan | undefined, requestSignal: AbortSignal,
  progress: (text: string) => void = () => {}, run: Runner = previewMcpReply,
  observe?: (event: AgentEvent) => void): Promise<PreviewReply> {
  if (!plan) return { reply: help, artifacts: [], route: ["Agent · No tools called"] };
  return executeHarness(plan, requestSignal, { progress, observe }, run);
}
