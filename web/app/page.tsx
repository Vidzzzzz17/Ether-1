import { Assistant } from "@/components/assistant";
import { pilotConfigured } from "@/lib/inference-access";
import { previewEnabled } from "@/lib/preview-access";
import { imageProvider } from "@/lib/preview-image";
export const dynamic = "force-dynamic";
export default function Home() {
  const hostedPreview = previewEnabled() || pilotConfigured();
  return <Assistant hostedPreview={hostedPreview} previewImage={hostedPreview && Boolean(imageProvider())} />;
}
