# Hosted deploy checklist (Vercel + Supabase)

Checked against `origin/main` 6f30ef5: `pnpm --filter @nuworks/web build` passes from a clean install with only dummy env values.

## Vercel project settings

| Setting | Value |
| --- | --- |
| Root Directory | `apps/web` (keep "Include files outside the Root Directory" on, so the pnpm workspace and `packages/contract` install) |
| Framework | Next.js (auto) |
| Install / build | defaults; Vercel reads `pnpm-lock.yaml` and runs `pnpm install` at the repo root |
| Node.js | 22.x or 24.x (`engines`: `>=22.12`) |
| `vercel.json` | not needed |

## Env names the web app reads

Set in the Vercel dashboard (Production and Preview). Names only.

| Name | Where it is used |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | browser and server |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser and server |
| `SUPABASE_URL` | server only |
| `SUPABASE_SERVICE_ROLE_KEY` | server only (agent routes, pairing); never in the browser or the agent |
| `SUPABASE_JWT_SECRET` | server only (`/api/agent/v1/session` mints the agent JWT) |

## Supabase dashboard steps (not done by migrations)

Migrations create `public.hook_before_user_created` and grant it to `supabase_auth_admin`. `supabase/config.jsonc` only wires it for local `supabase start`, so on a hosted project:

1. Auth, Hooks, Before User Created: enable, type Postgres function, pick `public.hook_before_user_created`. Without this, anyone can create an account by calling Auth directly (FR-ONB-1). The `profiles` email check still blocks the profile row.
2. Auth, Email: OTP length 6, and paste `supabase/templates/otp_code.html` so the email shows the code.
3. Auth, SMTP: custom sender. The built-in one mails team members only, 2 an hour.
4. Auth, URL Configuration: Site URL is the `*.vercel.app` URL.

## Agent

`agent/src/nuworks_agent/api.py` `_origin` accepts any `https` host and `http` only for localhost, so a `https://<app>.vercel.app` API URL works as is.
