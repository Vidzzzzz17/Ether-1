"""Standalone console entry point for the separate local preview modes."""
import argparse
import ctypes
import os
import sys
import local_text_preview
import edith_local_agent
import ether_local_pipeline

def main():
    parser = argparse.ArgumentParser(description="Substrate local model previews (Windows x64; no Ollama)")
    commands = parser.add_subparsers(dest="mode", required=True)
    commands.add_parser("install", help="Explicit first-time model download (~1.12 GB)")
    commands.add_parser("status", help="Verify installed runtime and model")
    for profile, name in (("ether","Ether-01"),("edith","Edith 1")):
        text_mode=commands.add_parser(profile, help=name+" single-model text preview")
        text_mode.add_argument("--json", action="store_true", help="Request and validate a JSON object.")
        text_mode.add_argument("prompt")
    agent = commands.add_parser("agent", help="Edith 1 local tool agent preview")
    agent.add_argument("question", nargs="?")
    agent.add_argument("--tool-plan", help="Explicit tool JSON (writes still require approval)")
    commands.add_parser("ether-pipeline-install", help="Explicit install of both Ether pipeline models")
    commands.add_parser("ether-pipeline-status", help="Verify both Ether pipeline models")
    commands.add_parser("ether-pipeline", help="Ether-01 local two-model pipeline").add_argument("prompt")
    args = parser.parse_args()
    if os.name == "nt" and getattr(sys, "frozen", False):
        # Use default Windows DLL search for the external pinned llama.cpp server.
        ctypes.windll.kernel32.SetDllDirectoryW(None)
    if args.mode.startswith("ether-pipeline"):
        sys.argv = [sys.argv[0]] + (["chat", "--", args.prompt] if args.mode == "ether-pipeline" else [args.mode.removeprefix("ether-pipeline-")])
        return ether_local_pipeline.main()
    if args.mode in ("install", "status"):
        sys.argv = [sys.argv[0], args.mode]
        return local_text_preview.main()
    if args.mode in ("ether", "edith"):
        sys.argv = [sys.argv[0], "chat", "--profile", args.mode] + (["--json"] if args.json else []) + ["--", args.prompt]
        return local_text_preview.main()
    sys.argv = [sys.argv[0]] + (["--tool-plan", args.tool_plan] if args.tool_plan is not None else []) + (["--", args.question] if args.question else [])
    return edith_local_agent.main()

if __name__ == "__main__":
    raise SystemExit(main())
