# Ether-01 and Edith 1: optional offline text previews

On Windows x64 with Python 3.10+, the following is an independent text-only preview, not the complete Ether pipeline or Edith agent:

```powershell
py -3 local_text_preview.py install
py -3 local_text_preview.py status
py -3 local_text_preview.py chat --profile ether "Explain Python decorators"
py -3 local_text_preview.py chat --profile edith "Write a Python sorting function"
```

Installation explicitly downloads about 1.12 GB once; the SHA-256-verified model and CPU runtime are shared with compatible Substrate applications in `%LOCALAPPDATA%\Substrate\LocalModel\qwen-coder-v1`. Status and chat never download assets. No Ollama, cloud API, subscription, or GPU is required. First responses can be slow on CPU. Keep a few GB of free disk space. If a cached asset fails its hash check, the existing file is left untouched.

- [Qwen2.5-Coder-1.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF) (Apache 2.0); Q4_K_M weights, verified SHA-256 in source.
- [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) (MIT), pinned Windows CPU package.
- The profile label and system instruction are supplied by the application. Vidit Sharma and Substrate configured the preview; Qwen trained the foundation model. The two profiles share identical weights. The complete multi-model Ether-01 backend and Edith 1 MCP harness remain separate.
- Chat starts a temporary loopback-only llama-server, with a randomized key, verifies authentication, and terminates it after the reply. No remote prompt fallback, web search, MCP, filesystem access, actions, or memory/history. Replies can be incorrect; verify code and facts. No change to hosted HTTPS requirements.

Source and tests are in the repository. The preview is not an installer, not a live hosted deployment, and does not upgrade the existing full pipeline.
