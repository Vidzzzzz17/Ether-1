# Edith 1 offline agent preview

Use the same free, verified Qwen2.5-Coder-1.5B model and llama.cpp CPU runtime as the text preview. This is an application-layer tool harness, not new model weights or full MCP parity. Ether-01 is unchanged.

```powershell
py -3 local_text_preview.py install
py -3 edith_local_agent.py "Multiply 17 by 19."
py -3 edith_local_agent.py
```

The interactive session supports arithmetic, word counting, and disposable notes (write/read/list). Each turn permits exactly one allowlisted, validated tool, followed by a real model answer based on the displayed verified tool output. Note writes require a separate exact interactive approval, even if the model chose the write. Ten notes maximum, in memory only; no files, shell, web, MCP connectors, external account access, cloud fallback or private data access. Type /exit to end the session and discard all notes.

The small model can produce invalid plans. Such plans fail closed. For a deterministic route, specify a JSON plan (see --help; allowed tools and schemas are in edith_local_agent.py). Model answers can still be inaccurate: the printed verified tool output is authoritative. Expect CPU startup latency on each inference, including planning and answering. This preview is not the original full Edith harness, and is not cloud-deployed.

## Offline text metrics

In interactive Edith, `/stats one two one` returns 3 words, 11 characters, 1 lines, 2 unique tokens without model inference. For longer text provide an explicit `text_stats` tool plan with a `text` argument (maximum 1,000 printable characters, including tabs/newlines). Words are whitespace-separated tokens; unique tokens are case-folded, punctuation retained; characters count Unicode code points and lines use Python `splitlines`. No note writes, filesystem, or network operations.
