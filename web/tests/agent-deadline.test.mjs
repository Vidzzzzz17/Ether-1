import assert from "node:assert/strict";
import test from "node:test";
import { planAgent, runAgent } from "../lib/ether-agent.ts";

const reply = label => ({ reply: label, artifacts: [], route: ["MCP · " + label + " (read-only)"] });
const abortSoon = controller => setTimeout(() => controller.abort(), 15);

test("noncooperative connector cannot keep a sequential run open after cancellation", { timeout: 1000 }, async () => {
  const controller = new AbortController();
  const plan = planAgent("/agent check the latest commits then show the architecture");
  const started = [];
  const timer = abortSoon(controller);
  try {
    const result = await runAgent(plan, controller.signal, undefined, async (command, signal) => {
      started.push(command.kind);
      assert.equal(signal.aborted, false);
      return new Promise(() => {}); // A broken connector ignores cancellation forever.
    });
    assert.deepEqual(started, ["commits"]);
    assert.match(result.reply, /Lookup window ended/);
    assert.match(result.reply, /Stopped before this lookup/);
    assert.deepEqual(result.route, ["Agent · 0/2 read-only lookups"]);
  } finally { clearTimeout(timer); }
});

test("parallel cancellation retains finished evidence and drops the stalled and late results", { timeout: 1000 }, async () => {
  const controller = new AbortController();
  const plan = planAgent("/agent find fetch on MDN and look up zod on npm");
  let late;
  const timer = abortSoon(controller);
  try {
    const result = await runAgent(plan, controller.signal, undefined, async command => {
      if (command.query === "fetch") return reply("Fetch API");
      return new Promise(resolve => { late = resolve; });
    });
    assert.match(result.reply, /1 of 2 public lookups returned results/);
    assert.match(result.reply, /Fetch API/);
    assert.match(result.reply, /Lookup window ended/);
    late(reply("Stale result"));
    await Promise.resolve(); // Late fulfillment cannot mutate the returned result.
    assert.doesNotMatch(result.reply, /Stale result/);
  } finally { clearTimeout(timer); }
});

test("already cancelled plan performs no lookups or progress", async () => {
  const controller = new AbortController();
  controller.abort();
  const plan = planAgent("/agent check the latest commits then show the architecture");
  let progressCalls = 0, connectorCalls = 0;
  const result = await runAgent(plan, controller.signal,
    () => { progressCalls++; }, async () => { connectorCalls++; return reply("Unexpected"); });
  assert.equal(progressCalls, 0);
  assert.equal(connectorCalls, 0);
  assert.match(result.reply, /0 of 2 public lookups returned results/);
  assert.match(result.reply, /Stopped before this lookup/);
});

test("broken progress callback cannot drop successful public lookup evidence", async () => {
  const plan = planAgent("/agent find fetch on MDN and look up zod on npm");
  const result = await runAgent(plan, new AbortController().signal,
    () => { throw new Error("closed status channel"); }, async command => reply(command.query));
  assert.match(result.reply, /Checked 2 public lookups/);
  assert.deepEqual(result.route, ["Agent · 2/2 read-only lookups", "MCP · fetch (read-only)", "MCP · zod (read-only)"]);
});

test("late rejection after cancellation is consumed instead of becoming unhandled", { timeout: 1000 }, async () => {
  const controller = new AbortController();
  const plan = planAgent("/agent check the latest commits");
  let rejectLate;
  const timer = abortSoon(controller);
  try {
    const result = await runAgent(plan, controller.signal, undefined, async () =>
      new Promise((_, reject) => { rejectLate = reject; }));
    assert.match(result.reply, /0 of 1 public lookups returned results/);
    rejectLate(new Error("late provider failure"));
    await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(result.reply, /late provider failure/);
  } finally { clearTimeout(timer); }
});
