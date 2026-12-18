import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { oauthOrigin, supabaseConfigured } from "@/lib/oauth";

export async function GET(request: Request) {
  const origin = oauthOrigin(request);
  if (!origin) return new Response("Invalid sign-in origin", { status: 403 });
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin), { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  if (!supabaseConfigured() || params.has("error") || params.getAll("code").length !== 1 || !code || code.length > 2048) return redirect("/auth?oauth_error=1");
  try {
    const db = await createClient();
    const { data, error } = await db.auth.exchangeCodeForSession(code);
    if (error || !data.session?.access_token) return redirect("/auth?oauth_error=1");
    return redirect("/");
  } catch { return redirect("/auth?oauth_error=1"); }
}
