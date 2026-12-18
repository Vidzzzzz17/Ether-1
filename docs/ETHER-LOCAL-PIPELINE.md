# Ether-01 local two-model pipeline

Separate from Edith 1 and the older larger hosted Ether-01 pipeline. This optional smaller two-model pipeline runs on CPU without Ollama, API keys, Python setup (using standalone EXE), or payments.

```powershell
.\Substrate-Local-Preview-x64.exe ether-pipeline-install
.\Substrate-Local-Preview-x64.exe ether-pipeline-status
.\Substrate-Local-Preview-x64.exe ether-pipeline "Explain Python functions in simple terms."
```

Or from source use `py -3 ether_local_pipeline.py install`, `py -3 ether_local_pipeline.py status`, and `py -3 ether_local_pipeline.py chat "Explain Python functions"`.

Explicit setup verifies both official Qwen GGUF assets and pinned llama.cpp CPU runtime. The general model adds about 1.12 GB to the existing coder cache, about 2.24 GB total. Disk and network are used only for explicit installation; no automatic downloads on chat. Model prompts run locally.

Pipeline: general Qwen2.5-1.5B-Instruct route and guidance → Qwen2.5-Coder-1.5B-Instruct draft → Qwen2.5-1.5B-Instruct review. Each stage runs separately with its own verified model alias. Invalid output or model failure stops the pipeline; no fallback silently counts as success. Only one model runs at a time, so CPU latency can be high; output remains fallible, no code execution or agent tools. The model weights were trained by Qwen; Vidit Sharma and Substrate configured this pipeline. Both official model repositories are Apache 2.0: [general](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) and [coder](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF). The larger hosted pipeline and Edith MCP are unchanged.
