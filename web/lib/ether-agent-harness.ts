import { McpLookupError, parseMcpCommand, previewMcpReply } from "./ether-mcp.ts";
import type { PreviewReply } from "./preview-stream";

export type Command = Exclude<NonNullable<ReturnType<typeof parseMcpCommand>>, {kind:"help"} | {kind:"invalid"}>;
export type AgentStep = { readonly label: string; readonly command: Command; readonly key: string };
export type AgentPlan = { readonly mode: "parallel" | "sequence" | "fallback" | "coverage"; readonly steps: readonly AgentStep[] };
type Outcome = { index: number; result: PreviewReply } | { index: number; reason: string };
export type AgentToolContext = Readonly<{ tool: string; remaining: number }>;
type ToolStatus = "evidence" | "empty" | "failed" | "cancelled";
export type AgentEvent = Readonly<
  | { kind: "plan"; mode: AgentPlan["mode"]; planned: number }
  | { kind: "tool_will_run"; tool: string; remaining: number }
  | { kind: "tool_finished"; tool: string; status: ToolStatus; elapsedMs: number }
  | { kind: "tool_denied"; reason: "invalid_plan" | "cancelled" | "budget" | "policy" }
  | { kind: "finished"; attempted: number; evidence: number; status: "completed" | "cancelled" | "denied" }
>;
type Runner = typeof previewMcpReply;
export const MAX_AGENT_STEPS = 3;

export function makeStep(key: string): AgentStep | undefined {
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

const resultStatus = (outcome: Outcome) =>
  "result" in outcome && outcome.result.evidenceFound !== false;
const safeToolLabel = (step: AgentStep) => step.label.split(" · ")[0];

// The hook is server code, not a web callback. Observers see only frozen
// lifecycle metadata, not tool arguments, raw results, files or chat history.
export async function executeHarness(plan: AgentPlan, caller: AbortSignal,
    hooks: { beforeTool?: (context: AgentToolContext) => boolean; observe?: (event: AgentEvent) => void;
      progress?: (status: string) => void } = {},
    run: Runner = previewMcpReply): Promise<PreviewReply> {
  const emit = (event: AgentEvent) => { try { hooks.observe?.(Object.freeze(event)); } catch { /* non-authoritative observer */ } };
  const progress = (label: string) => { try { hooks.progress?.(label); } catch { /* the view cannot authorize tools */ } };
  const refuse = (reason: "invalid_plan" | "cancelled" | "budget"): PreviewReply => {
    emit({kind:"tool_denied",reason});
    emit({kind:"finished",attempted:0,evidence:0,status:reason==="cancelled"?"cancelled":"denied"});
    return { reply: reason === "cancelled" ? "Agent stopped before running any tools." : "Agent could not validate a read-only plan. No tools were run.",
      artifacts: [], route: ["Agent · No tools called"] };
  };
  if (caller.aborted) return refuse("cancelled");
  if (!["parallel","sequence","fallback","coverage"].includes(plan.mode) ||
      !Array.isArray(plan.steps) || !plan.steps.length) return refuse("invalid_plan");
  if (plan.steps.length > MAX_AGENT_STEPS) return refuse("budget");
  if (plan.mode === "coverage" && plan.steps.length !== 3) return refuse("invalid_plan");
  const canonical = plan.steps.map(raw => typeof raw?.key === "string" ? makeStep(raw.key) : undefined);
  if (canonical.some(step => !step) || new Set(canonical.map(step => step?.key.toLowerCase())).size !== canonical.length)
    return refuse("invalid_plan");
  // The parsed, trusted command is rebuilt from its allowlisted key; no model
  // JSON or result string is ever executed as a command or trusted label.
  const steps = canonical as AgentStep[];
  const signal = AbortSignal.any([caller, AbortSignal.timeout(28_000)]);
  emit({kind:"plan",mode:plan.mode,planned:steps.length});
  let attempts = 0;
  const invoke = async (step: AgentStep, index: number): Promise<Outcome> => {
    if (signal.aborted) {
      emit({kind:"tool_denied",reason:"cancelled"});
      return {index,reason:"Stopped before this lookup."};
    }
    if (attempts >= MAX_AGENT_STEPS) {
      emit({kind:"tool_denied",reason:"budget"});
      return {index,reason:"Read-only tool budget reached."};
    }
    const tool = safeToolLabel(step);
    if (hooks.beforeTool) {
      let allowed = false;
      try { allowed = hooks.beforeTool(Object.freeze({tool,remaining:MAX_AGENT_STEPS-attempts})) === true; }
      catch { /* fail closed on policy error */ }
      if (!allowed) {
        emit({kind:"tool_denied",reason:"policy"});
        return {index,reason:"The pre-tool policy blocked this lookup."};
      }
      if (signal.aborted) {
        emit({kind:"tool_denied",reason:"cancelled"});
        return {index,reason:"Stopped before this lookup."};
      }
    }
    attempts++;
    emit({kind:"tool_will_run",tool,remaining:MAX_AGENT_STEPS-attempts});
    const started = Date.now();
    let status: ToolStatus = "failed";
    try {
      const data = await run(step.command, signal);
      if (signal.aborted) {
        status = "cancelled";
        return {index,reason:"Lookup window ended."};
      }
      status = data.evidenceFound === false ? "empty" : "evidence";
      return {index,result:data};
    } catch (error) {
      if (signal.aborted) status = "cancelled";
      return {index,reason:signal.aborted ? "Lookup window ended." :
        error instanceof McpLookupError ? error.message : "This lookup did not finish."};
    } finally {
      emit({kind:"tool_finished",tool,status,elapsedMs:Date.now()-started});
      if (!signal.aborted) progress(tool + (status === "evidence" ? " returned evidence." :
        status === "empty" ? " had no matches." : " did not return a result."));
    }
  };
  const outcomes: Outcome[] = [];
  if (plan.mode === "fallback") {
    for (let i=0; i<steps.length && !signal.aborted; i++) {
      progress((i ? "Trying a backup source: " : "Checking ") + safeToolLabel(steps[i]) + "…");
      const result = await invoke(steps[i],i);
      outcomes.push(result);
      if (resultStatus(result)) break;
    }
  } else if (plan.mode === "coverage") {
    progress("Checking " + steps.slice(0,2).map(safeToolLabel).join(", ") + "…");
    outcomes.push(...await Promise.all(steps.slice(0,2).map(invoke)));
    // Seek a second independent source only if one is missing. The fallback
    // was preflighted; nothing in a tool response can influence which tool runs.
    if (!signal.aborted && outcomes.filter(resultStatus).length < 2) {
      progress("Checking a backup for missing evidence: " + safeToolLabel(steps[2]) + "…");
      outcomes.push(await invoke(steps[2],2));
    }
  } else {
    progress("Checking " + steps.map(safeToolLabel).join(", ") + "…");
    if (plan.mode === "sequence") {
      for (let i=0; i<steps.length; i++) outcomes.push(await invoke(steps[i],i));
    } else outcomes.push(...await Promise.all(steps.map(invoke)));
  }
  const count = outcomes.filter(resultStatus).length;
  const state = signal.aborted ? "cancelled" : "completed";
  emit({kind:"finished",attempted:attempts,evidence:count,status:state});
  const summary = count === attempts && attempts > 0 ?
    "Checked " + count + " public " + (count === 1 ? "source." : "lookups.") :
    count + " of " + attempts + " public lookups returned evidence.";
  return {
    reply: (state === "cancelled" ? "Agent stopped. " : "") + summary + "\n\n" +
      outcomes.map(o => (o.index+1) + ". " + steps[o.index].label + "\n" +
        ("result" in o ? o.result.reply : o.reason)).join("\n\n"),
    artifacts: outcomes.flatMap(o => "result" in o ? o.result.artifacts : []),
    route: ["Agent · " + count + "/" + attempts + " read-only lookups",
      ...outcomes.flatMap(o => "result" in o ? o.result.route : [])],
  };
}
