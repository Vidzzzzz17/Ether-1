import { Assistant } from "@/components/assistant";
import { previewEnabled } from "@/lib/preview-access";
import { imageProvider } from "@/lib/preview-image";
export const dynamic = "force-dynamic";
export default function Home() {
  const hostedPreview = previewEnabled();
  return <Assistant hostedPreview={hostedPreview} previewImage={hostedPreview && Boolean(imageProvider())} />;
}
