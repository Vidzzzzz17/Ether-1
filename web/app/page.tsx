import { Assistant } from "@/components/assistant";
export const dynamic = "force-dynamic";
export default function Home() {
  const hostedPreview = process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development";
  return <Assistant hostedPreview={hostedPreview} />;
}
