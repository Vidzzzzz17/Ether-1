# Standalone Windows local model preview

This is an unsigned Windows x64 console executable, not an installer and not a full Ether-01 pipeline or Edith MCP runtime. GitHub draft releases require owner access. Download the EXE and matching SHA-256 digest; verify with `Get-FileHash -Algorithm SHA256 .\Substrate-Local-Preview-x64.exe`. Run from PowerShell:

```powershell
.\Substrate-Local-Preview-x64.exe install
.\Substrate-Local-Preview-x64.exe status
.\Substrate-Local-Preview-x64.exe ether "Explain a Python function"
.\Substrate-Local-Preview-x64.exe edith "Explain recursion"
.\Substrate-Local-Preview-x64.exe agent "Multiply 17 by 19 using the calculate tool."
.\Substrate-Local-Preview-x64.exe agent
```

Python is bundled; no Ollama, cloud API or paid subscription. The EXE contains no model weights. Explicit install downloads and verifies the same shared model cache (~1.12 GB). No external data or private files are accessed by the agent. In-memory session notes are discarded when exiting. When a tool is selected, Edith returns the actual calculator/word-count/session-note result directly rather than asking the model to paraphrase it; ordinary no-tool chat remains model-generated. A rejected write explicitly says it was denied, and the data stays untouched. The `agent --tool-plan` option accepts an explicit JSON plan for reliable scripted or test use; it does not bypass approval. In an interactive agent session, `/find words` searches note names and contents case-insensitively within the current session and returns matching names only; no model call or approval needed for this read-only search. The explicit `note_search` tool takes a nonempty query up to 100 characters. See the separate local text and agent documentation.

Build tool: [PyInstaller](https://pypi.org/project/pyinstaller/6.22.3/) (GPL with executable-distribution exception); bundled interpreter [Python 3.11](https://www.python.org/downloads/release/python-3110/) (PSF license). Separate downloaded model: [Qwen](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF) (Apache 2.0); runtime: [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT). Windows SmartScreen may warn because the EXE is unsigned. The GitHub draft is an owner review build, not a public release.
