export function oauthOrigin(request: Request) {
  const configured = process.env.ETHER_OAUTH_ORIGIN;
  try {
    const u = new URL(configured || request.url);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    // A live deployment must declare its trusted canonical origin.
    if (process.env.VERCEL === "1" && !configured) return null;
    if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) return null;
    if (u.username || u.password || (configured && (u.pathname !== "/" || u.search || u.hash))) return null;
    return u.origin;
  } catch { return null; }
}
export function configuredProvider(value: unknown): value is "google" | "github" {
  return (value === "google" && process.env.NEXT_PUBLIC_ETHER_OAUTH_GOOGLE === "1") ||
    (value === "github" && process.env.NEXT_PUBLIC_ETHER_OAUTH_GITHUB === "1");
}
export function supabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
