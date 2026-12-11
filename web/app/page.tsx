import { mcpPreviewEnabled } from "@/lib/ether-mcp";
import { Assistant } from "@/components/assistant";
import { pilotConfigured } from "@/lib/inference-access";
import { previewEnabled } from "@/lib/preview-access";
import { qwenBridgeConfigured } from "@/lib/qwen-bridge";
export const dynamic = "force-dynamic";
export default function Home() {
  const hostedPreview = previewEnabled() || pilotConfigured();
  return <Assistant textOnly hostedPreview={hostedPreview} qwenPipeline={qwenBridgeConfigured()} mcpTools={mcpPreviewEnabled()} />;
}
