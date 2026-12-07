export const previewEnabled = () => process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development";

export function samePreviewOrigin(request: Request) {
  try {
    const origin = new URL(request.headers.get("origin") ?? "");
    const loopback = process.env.VERCEL !== "1" && ["localhost", "127.0.0.1"].includes(origin.hostname);
    return origin.host === request.headers.get("host") && (origin.protocol === "https:" || loopback)
      && request.headers.get("sec-fetch-site") !== "cross-site";
  } catch { return false; }
}
