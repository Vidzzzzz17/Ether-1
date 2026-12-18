"""Standalone console entry point for the separate local preview modes."""
import argparse
import ctypes
import os
import sys
import local_text_preview
import edith_local_agent

def main():
    parser = argparse.ArgumentParser(description="Substrate local model previews (Windows x64; no Ollama)")
    commands = parser.add_subparsers(dest="mode", required=True)
    commands.add_parser("install", help="Explicit first-time model download (~1.12 GB)")
    commands.add_parser("status", help="Verify installed runtime and model")
    commands.add_parser("ether", help="Ether-01 single-model text preview").add_argument("prompt")
    commands.add_parser("edith", help="Edith 1 single-model text preview").add_argument("prompt")
    commands.add_parser("agent", help="Edith 1 local tool agent preview").add_argument("question", nargs="?")
    args = parser.parse_args()
    if os.name == "nt" and getattr(sys, "frozen", False):
        # Use default Windows DLL search for the external pinned llama.cpp server.
        ctypes.windll.kernel32.SetDllDirectoryW(None)
    if args.mode in ("install", "status"):
        sys.argv = [sys.argv[0], args.mode]
        return local_text_preview.main()
    if args.mode in ("ether", "edith"):
        sys.argv = [sys.argv[0], "chat", "--profile", args.mode, "--", args.prompt]
        return local_text_preview.main()
    sys.argv = [sys.argv[0]] + (["--", args.question] if args.question else [])
    return edith_local_agent.main()

if __name__ == "__main__":
    raise SystemExit(main())
