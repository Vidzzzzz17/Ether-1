import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EdithWorkspace } from "@/components/edith-workspace";
import { mcpPreviewEnabled } from "@/lib/ether-mcp";
import { qwenBridgeConfigured } from "@/lib/qwen-bridge";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edith 1 | Agent workspace", robots: { index: false, follow: false } };
export default function EdithPage() {
  if (!mcpPreviewEnabled()) notFound();
  return <EdithWorkspace qwenPlannerAvailable={qwenBridgeConfigured()} />;
}
