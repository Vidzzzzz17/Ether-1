"use client";
import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { canvasFilename } from "@/lib/canvas-export";
import type { Artifact } from "@/lib/types";

export function CanvasExportActions({ artifact, content }: { artifact: Artifact; content: string }) {
  const [status, setStatus] = useState("");
  const fileName = canvasFilename(artifact);

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setStatus(artifact.type === "code" ? "Code copied." : "Text copied.");
    } catch {
      setStatus("Clipboard unavailable. Select and copy from the editor.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    try { link.click(); } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  return <div className="canvas-export">
    <div className="canvas-export-buttons">
      <button type="button" className="download-button" onClick={copy} disabled={!content}>
        <Copy size={14} aria-hidden="true"/> {artifact.type === "code" ? "Copy code" : "Copy text"}
      </button>
      <button type="button" className="download-button" onClick={download}>
        <Download size={14} aria-hidden="true"/> Download {fileName.slice(fileName.lastIndexOf("."))}
      </button>
    </div>
    <p role="status" className="canvas-export-status">{status}</p>
  </div>;
}
