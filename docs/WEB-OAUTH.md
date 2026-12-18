# Ether / Edith OAuth web setup

The web assistant continues to support email and password. Google and GitHub are separately opt-in, use a server-initiated Supabase PKCE flow and a same-origin callback. No OAuth credentials are bundled. Existing inference requires an enrolled user and quota validation in authenticated pilot mode; OAuth login does not enroll an account or grant more privileges.

1. Use an existing **dedicated Ether** Supabase project if available; do not reuse Axiom's database without an explicit decision. Set the public project URL and publishable/anon key from that project.
2. Configure Google OAuth and/or GitHub OAuth in the appropriate official provider console. Supply the OAuth client ID and secret only in Supabase Authentication > Providers. The provider callback is `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Add the exact app callback URL `https://<ether-app>/auth/oauth/callback` to the Supabase Auth allowed redirect URL list. Set `ETHER_OAUTH_ORIGIN` to the canonical HTTPS app origin with no path; set `NEXT_PUBLIC_ETHER_OAUTH_GOOGLE=1` and/or `NEXT_PUBLIC_ETHER_OAUTH_GITHUB=1` only after provider configuration. Rebuild the web app.
4. Validate one successful sign-in and sign-out per provider in the intended deployment before enabling public access. User identity is checked with Supabase; never authorize from editable profile metadata. Hosted pilot enrollment still requires explicit owner approval.

Official references: https://supabase.com/docs/guides/auth/social-sign-in/auth-google and https://supabase.com/docs/guides/auth/social-sign-in/auth-github.

Local Windows and Android runtime tools remain offline and do not need OAuth, an API key, Ollama, or a new account. No standalone model binaries or existing source changed for that purpose.
