# Edith 1 runtime agent harness

Edith 1 is the agent and tool runtime. Ether‑01 is a separate model. This is the chat runtime, not the [model evaluation harness](https://github.com/vidit5791/Ether-1/blob/feature/ether-01-model-harness/docs/MODEL-HARNESS.md).
It has its own workspace at `/edith`, available only in the protected preview when `ETHER_ENABLE_READ_ONLY_MCP=1`.

## Try it

- `/edith research CSS container queries` checks two public sources and seeks
  an independent backup only if evidence is missing.
- `/edith research Azure App Service deployment slots` checks the official
  Microsoft Learn MCP with a fixed public-search fallback.
- `/edith check the latest commits then show the architecture` runs the validated
  public GitHub and Project Docs reads in order.

Messages in the dedicated workspace automatically use Edith, so the slash prefix is optional there. The old `/agent` command is an alias.

## Runtime and hooks

1. **Plan:** resolve supported plain-language goals to fixed, reviewed MCP
   actions. Explicit research uses a named workflow.
2. **Before tools:** canonicalize the entire plan against the allowlisted
   command registry. Deny unknown or duplicate commands, more than three
   steps, attachments, and aborted requests before dispatch. Each run has at
   most three public lookups and a bounded execution window.
3. **After tools:** classify results as evidence, empty, failure, or cancelled.
   A fixed backup can fill missing coverage; no remote result can choose the
   next tool or become a model instruction. The response shows sources and a
   per-step trace.
4. **Hooks:** trusted server code can register a `beforeTool(context)` policy
   to veto an already-approved tool. It cannot add tools, change arguments, or
   bypass the allowlist. Errors deny the call.
   The lifecycle observer `observe(event)` receives frozen, server-side plan and
   tool lifecycle metadata such as the approved source, status, remaining
   budget, and elapsed time. It never receives arguments, results, chat
   history, or attachments. It cannot authorize calls.

## Optional Qwen planner

On explicit `/edith research <public topic>` requests, an already-configured
Qwen bridge can choose one existing workflow ID. The bridge needs
`ETHER_QWEN_PIPELINE_URL` and `ETHER_QWEN_SERVICE_TOKEN` on the protected preview.
The planner sees the public topic and fixed choices, not the chat history,
attached files, tool results, or provider credentials. The runtime, not Qwen,
sets the arguments drawn from the original topic and authorizes tools. Invalid,
timed-out, or missing planner output uses the built-in workflow. The selected
planning mode is labeled in the result; no basic chat model is silently
substituted for Qwen here.

This is an opt-in, bounded public research capability. It does not run background
jobs, execute code, use private accounts, write to applications, or deploy. To
enable any future write action, design a separate permission and approval flow.

Run tests with Node 24: `cd web && node --test tests/*.test.mjs`.
