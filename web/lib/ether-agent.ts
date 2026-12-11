import { McpLookupError, parseMcpCommand, previewMcpReply } from "./ether-mcp.ts";
import type { PreviewReply } from "./preview-stream";

type Command = NonNullable<ReturnType<typeof parseMcpCommand>>;
type Step = { label: string; command: Command; key: string };
export type AgentPlan = { mode: "parallel" | "sequence" | "fallback"; steps: Step[] };
const help = [
  "Agent mode runs up to three read-only public lookups. It doesn't use private accounts or run code.",
  "Try: /agent compare Node.js and Python support dates",
  "Try: /agent check CSS grid compatibility",
  "Try: /agent find fetch on MDN and look up zod on npm",
  "Try: /agent check the latest commits then show the architecture",
  "Try: /agent how do I configure Azure App Service deployment slots?",
  "Try: /agent evaluate the npm package zod",
  "Agent selects sources for supported tasks. Use public search terms only; type /mcp to browse sources.",
].join("\n");

export const isAgentRequest = (s: string) => /^\/agent(?:\s|$)/i.test(s);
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
function step(key: string): Step | undefined {
  const command = parseMcpCommand(key);
  switch (command?.kind) {
    case "remote":
    case "public": return { key, command, label: command.connector.label + " · " + command.query };
    case "builds": return { key, command, label: "GitHub · workflow status" };
    case "commits": return { key, command, label: "GitHub · recent commits" };
    case "issue": return { key, command, label: "GitHub · issue #" + command.number };
    case "docs": return { key, command, label: "Project Docs · " + command.page };
  }
}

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
  const body = message.replace(/^\/agent\s*/i, "").trim().replace(/[?!]+$/, "");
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

type Outcome = { result: PreviewReply } | { reason: string };
type Runner = typeof previewMcpReply;
export async function runAgent(plan: AgentPlan | undefined, requestSignal: AbortSignal,
  progress: (text: string) => void = () => {}, run: Runner = previewMcpReply): Promise<PreviewReply> {
  if (!plan || !plan.steps.length || plan.steps.length > 3) return { reply: help, artifacts: [], route: ["Agent · No tools called"] };
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(28_000)]);
  let completed = 0;
  const fetchStep = async (step: Step): Promise<Outcome> => {
    if (signal.aborted) return { reason: "Stopped before this lookup." };
    try { return { result: await run(step.command, signal) }; }
    catch (error) {
      return { reason: signal.aborted ? "Lookup window ended." :
        error instanceof McpLookupError ? error.message : "This lookup did not finish." };
    } finally {
      completed++;
      if (!signal.aborted && completed < plan.steps.length) progress(completed + "/" + plan.steps.length + " lookups finished…");
    }
  };
  const outcomes: Outcome[] = [];
  if (plan.mode === "fallback") {
    for (const step of plan.steps) {
      if (signal.aborted) break;
      progress((outcomes.length ? "Trying a backup source: " : "Checking ") + step.label.split(" · ")[0] + "…");
      const result = await fetchStep(step);
      outcomes.push(result);
      if ("result" in result && result.result.evidenceFound !== false) break;
    }
  } else {
    progress("Checking " + plan.steps.map(s => s.label.split(" · ")[0]).join(", ") + "…");
    if (plan.mode === "sequence") {
      for (const step of plan.steps) outcomes.push(await fetchStep(step));
    } else outcomes.push(...await Promise.all(plan.steps.map(fetchStep)));
  }
  const count = outcomes.filter(o => "result" in o && o.result.evidenceFound !== false).length;
  return {
    reply: (count === outcomes.length ? "Checked " + count + " public " + (count === 1 ? "source." : "lookups.") :
      count + " of " + outcomes.length + " public lookups returned results.") +
      "\n\n" + outcomes.map((o, i) => (i + 1) + ". " + plan.steps[i].label + "\n" + ("result" in o ? o.result.reply : o.reason)).join("\n\n"),
    artifacts: outcomes.flatMap(o => "result" in o ? o.result.artifacts : []),
    route: ["Agent · " + count + "/" + outcomes.length + " read-only lookups",
      ...outcomes.flatMap(o => "result" in o ? o.result.route : [])],
  };
}
