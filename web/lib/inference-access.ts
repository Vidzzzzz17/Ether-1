import { previewEnabled, samePreviewOrigin } from "./preview-access";

type Lane = "chat" | "image";
type Access = { mode: "preview" | "pilot" } | { response: Response };

function settings() {
  if (process.env.ETHER_ENABLE_AUTHENTICATED_PILOT !== "1") return;
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = process.env.ETHER_QUOTA_SERVICE_ROLE_KEY;
  if (!raw || !publishable || !admin || admin === publishable) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") return;
    return { base: url.origin, publishable, admin };
  } catch { return; }
}

export function pilotConfigured() { return Boolean(settings()); }

function deny(status: number, detail: string, extra?: Record<string,string>): Access {
  return { response: Response.json({ detail }, { status, headers: { "Cache-Control":"no-store", ...extra } }) };
}

// Authorize after request validation, before any billable model call. Preview
// requests use the existing short instance limits. Outside preview, use only
// authenticated, explicitly enrolled users and durable server-side quotas.
export async function requireInferenceAccess(request: Request, lane: Lane): Promise<Access> {
  const pilot = previewEnabled() ? undefined : settings();
  if (!previewEnabled() && !pilot) return deny(404, "Hosted chat is not enabled.");
  if (!samePreviewOrigin(request)) return deny(403, "Send the request from Ether-01.");
  if (!pilot) return { mode:"preview" };

  const authorization=request.headers.get("authorization");
  if (!authorization || !/^Bearer [A-Za-z0-9._~-]{16,5000}$/i.test(authorization))
    return deny(401, "Sign in to use Ether-01.");

  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(7000)]);
  try {
    const auth=await fetch(pilot.base+"/auth/v1/user",{
      redirect:"error",cache:"no-store",signal,
      headers:{apikey:pilot.publishable,Authorization:authorization},
    });
    if (auth.status===401 || auth.status===403) return deny(401,"Please sign in again.");
    if (!auth.ok) return deny(503,"Sign-in verification is unavailable. Try again shortly.");
    const user=await auth.json();
    if (typeof user.id!=="string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(user.id))
      return deny(401,"Please sign in again.");

    const quota=await fetch(pilot.base+"/rest/v1/rpc/ether_consume_inference",{
      method:"POST",redirect:"error",cache:"no-store",signal,
      headers:{"Content-Type":"application/json",apikey:pilot.admin,Authorization:"Bearer "+pilot.admin},
      body:JSON.stringify({p_user_id:user.id,p_lane:lane}),
    });
    if (!quota.ok) return deny(503,"Usage limits are unavailable. Try again shortly.");
    switch(await quota.json()){
      case "allowed": return { mode:"pilot" };
      case "not_enrolled": return deny(403,"This account is not enrolled in the Ether-01 pilot.");
      case "rate_limited": return deny(429,"You’ve reached the hourly pilot limit. Try again after the next hour.",{
        "Retry-After":String(3600-Math.floor(Date.now()/1000)%3600),
      });
      default: return deny(503,"Usage limits are unavailable. Try again shortly.");
    }
  } catch { return deny(503,"Access verification is unavailable. Try again shortly."); }
}
