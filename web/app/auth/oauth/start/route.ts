import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { configuredProvider, oauthOrigin, supabaseConfigured } from "@/lib/oauth";

export async function POST(request: Request) {
  const origin = oauthOrigin(request);
  if (!origin || request.headers.get("origin") !== origin || request.headers.get("sec-fetch-site") === "cross-site")
    return new Response("Invalid sign-in origin", { status: 403 });
  const failure = () => NextResponse.redirect(new URL("/auth?oauth_error=1", origin), { status: 303, headers: { "Cache-Control": "no-store" } });
  if (!supabaseConfigured()) return failure();
  try {
    const body = await request.formData();
    const provider = body.get("provider");
    if (body.getAll("provider").length !== 1 || !configuredProvider(provider)) return failure();
    const db = await createClient();
    const { data, error } = await db.auth.signInWithOAuth({ provider, options: { redirectTo: origin + "/auth/oauth/callback", skipBrowserRedirect: true, scopes: provider === "github" ? "read:user user:email" : "openid email profile" } });
    if (error || !data.url) return failure();
    const target = new URL(data.url);
    if (target.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin || target.pathname !== "/auth/v1/authorize") return failure();
    return NextResponse.redirect(target, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch { return failure(); }
}
