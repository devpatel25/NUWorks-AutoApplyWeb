# Hosted setup runbook (#52)

Puts the app on one Supabase Free project and one Vercel Hobby project for the demo, with a 2-hour cap. **Dev does every account, dashboard and key step himself.** This file has names and commands only: no keys, no URLs with passwords, no refs.

**Scope (honest line, reusable in the README).** Deployed app runs on a single demo Supabase project with fictional seed data; a separate clean prod project is future work (PRD §5).

Sources: `supabase/config.jsonc`, `supabase/migrations/`, `supabase/seed/` (`run.ts`, `guard.ts`, `apply-seed.ts`), `process.env.*` reads in `apps/web/src`, `agent/src/nuworks_agent/api.py`, `docs/demo-runbook.md` (Part D needs this file).

**Secrets rule for every step.** Paste a secret into the shell with `read -rs NAME` (no echo, nothing in shell history) and `export NAME`, never as an inline `NAME=value` on the command line, and never into a file in the repo. Close the terminal when done. `apps/web/.env.local` stays local-only and is not used here.

```bash
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY   # example pattern
```

## 0. Before you start

- Supabase CLI installed (`supabase --version`; 3.x tested locally), logged in: `supabase login` (opens a browser).
- `pnpm install` done in this repo, on an up-to-date `main`.
- `cd agent && uv sync` done, for step 9.

## 1. Create the Supabase project (prod)

1. https://supabase.com/dashboard → **New project**. Organization: yours (Free plan). Name: `nuworks-autoapply`. Region: East US. Generate a strong **database password** and keep it in your password manager (you need it in steps 2 and 6).
2. Wait until the project is healthy (about 2 minutes).
3. Write down (not in the repo) the **project ref**: the subdomain in `https://<ref>.supabase.co`, also shown under **Project Settings → General**.

Staging is skipped today. This one project is the **demo stack (staging role)**: it gets the seeded demo student (step 6), so it is not a clean production database.

## 1b. JWT check (do this before anything else)

This is the riskiest step, so it goes first. `POST /api/agent/v1/session` signs the agent's 15-minute token with **HS256** and `SUPABASE_JWT_SECRET`, with no `iss` claim (`apps/web/src/lib/agent-jwt.ts`). Realtime and Storage accept that token only if the project still trusts its legacy HS256 secret.

1. **Project Settings → JWT Keys**.
2. Open the **Legacy JWT Secret** tab. Pass: a secret is shown and can be revealed, and it is not marked revoked. If the page offers **Migrate JWT secret**, that is fine: migrating keeps the legacy secret as a trusted key. Do not revoke it.
3. Fail: there is no legacy secret, or it is revoked and only asymmetric (ECC/RSA) keys are listed. **Stop and report to orch.** The fix is a code change to `agent-jwt.ts`, not a dashboard setting. Without it, the agent's Storage upload (demo runbook C7) and Realtime break.

Copy the secret into Vercel in step 7, not anywhere else.

## 2. Link and push migrations

From the repo root:

```bash
supabase link --project-ref <ref>
```

It asks for the database password from step 1. Then:

```bash
supabase db push --dry-run
```

Expect exactly these four migrations, in order:

- `20261204000001_core_tables.sql`: tables, RLS, `hook_before_user_created`
- `20261204000002_status_machine.sql`
- `20261204000003_supporting_tables.sql`: also creates the `resumes` bucket and its Storage policies
- `20261204000004_insert_new_jobs.sql`

Then:

```bash
supabase db push
```

Do **not** run `supabase config push`. `config.jsonc` holds local values (`site_url` `http://127.0.0.1:3000`, local SMTP), and pushing them would overwrite the hosted Auth settings. Steps 3, 4 and 8 set Auth in the dashboard instead.

Check: **Table Editor** lists `profiles`, `jobs`, `applications`, `tailored_documents` and the rest, each with RLS on.

## 3. Enable the auth hook (FR-ONB-1)

The function exists after step 2. Turn it on:

1. **Authentication → Hooks** (or **Auth Hooks**) → **Add hook** → **Before User Created**.
2. Hook type: **Postgres**. Schema: `public`. Function: `hook_before_user_created`.
3. Enable → **Create**.

Grants are already in the migration (`supabase_auth_admin` can execute it, `anon` and `authenticated` can't).

Check (after step 8): signing in with a non-`@northeastern.edu` address fails, even if the UI check is bypassed. The hook returns 403 "Only @northeastern.edu email addresses can sign up."

## 4. Email OTP: template and sender

**4a. Template (required).** The app signs in with a 6-digit code (`verifyOtp`), but the hosted default emails send a link. Without this step, nobody gets a code.

1. **Authentication → Emails → Templates**.
2. **Magic Link**: subject `Your sign-in code`, body = the contents of `supabase/templates/otp_code.html` (it uses `{{ .Token }}`). Save.
3. **Confirm signup**: same subject and body. Save. (A first-time user gets this one; a returning user gets Magic Link.)

**4b. Sender (decide).**

- **Today (default): built-in sender.** It only delivers to members of the Supabase organization, at about 2 emails an hour. Dev's own @northeastern.edu address works if it is the org's login email; classmates and the partner do not receive codes. Enough for the video.
- **Later: custom SMTP** (needed before anyone else signs in, PRD section 3). **Authentication → Emails → SMTP Settings** → enable custom SMTP with a free sender's host, port, user, password and a sender address. Credentials live only in the dashboard. Domain verification can take longer than today's cap, so it is out of scope for today.

**4c. Rate limit.** **Authentication → Rate Limits** shows the email limit. With the built-in sender it is fixed; with custom SMTP, raise it from the default if testers hit it.

## 5. Storage bucket

Nothing to click. Migration `20261204000003_supporting_tables.sql` creates the private `resumes` bucket (5 MB limit, `application/pdf` only) and its policies `resumes_select`, `resumes_agent_insert` and `resumes_agent_update`.

Check: **Storage** shows `resumes` marked **Private**, and **Storage → Policies** lists the three policies.

## 6. Seed the demo student

The seed uses an **owner Postgres connection string**, not the service role key: `supabase/seed/run.ts` reads `SEED_DATABASE_URL` and connects with `pg`. The guard (`guard.ts`) allows only `SEED_TARGET=local` or `SEED_TARGET=staging` with the project ref named. It trusts the named ref and does not know which project is prod. Since today's single project is the demo stack, name its ref and leave `PROD_REF` unset.

1. Dashboard → **Connect** → **Session pooler** (IPv4; the Direct connection is IPv6-only on Free). Copy the URI. Its user is `postgres.<ref>`, which is what the guard checks. Replace `[YOUR-PASSWORD]` with the step 1 password.
2. In the shell:

```bash
read -rs SEED_DATABASE_URL && export SEED_DATABASE_URL
```

Paste the URI with `?sslmode=require` on the end, then press Enter.

Run this from the laptop shell, never from a Vercel build. The guard refuses when `NODE_ENV` or `VERCEL_ENV` is `production`, so check that both are unset: `echo "${NODE_ENV:-unset} ${VERCEL_ENV:-unset}"`.

```bash
SEED_TARGET=staging SEED_STAGING_REF=<ref> pnpm --filter @nuworks/supabase-tests seed
```

Expect: `seeded 13 jobs, ...` (counts only; it never prints the URL). Running it again is safe: it replaces the demo student's rows.

If the guard refuses, its message says why. A "matches neither the host nor the username" error means the URI is for a different project. If Postgres refuses the `auth.users` insert, stop and tell orch; do not work around it with the service role key.

```bash
unset SEED_DATABASE_URL
```

## 7. Vercel project

1. https://vercel.com/new → **Import** the GitHub repo (Hobby).
2. **Root Directory**: `apps/web`. Framework: Next.js (auto). Keep **Include files outside the root directory** on: the app imports `@nuworks/contract` from `packages/contract`. Install and build commands: defaults (pnpm is detected from the root `pnpm-lock.yaml`). No `vercel.json` needed. **Node.js Version** (Settings → Build and Deployment): 22.x or newer, since the root `package.json` requires `node >=22.12`. A clean-install build passes (checked by ag2).
3. **Environment Variables**, for **Production** only (previews must not point at this project). These names are every `process.env.*` the app reads:

| Name | Value from Supabase | Exposed to browser |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | yes (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Project Settings → API Keys**: publishable key (or legacy `anon`) | yes (public) |
| `SUPABASE_URL` | same `https://<ref>.supabase.co` | no |
| `SUPABASE_SERVICE_ROLE_KEY` | **API Keys**: secret key (or legacy `service_role`). Mark **Sensitive** | **no, never `NEXT_PUBLIC_`** |
| `SUPABASE_JWT_SECRET` | **Project Settings → JWT Keys → Legacy JWT Secret** (reveal and copy). Mark **Sensitive** | **no** |

The service role key and JWT secret go to the Vercel server env only. They never go to the agent, the browser or the repo.

4. **Deploy**. Write down the production domain, `https://<project>.vercel.app`.

`SUPABASE_JWT_SECRET` is the legacy secret you checked in step 1b.

## 8. Auth URLs

**Authentication → URL Configuration**:

- **Site URL**: `https://<project>.vercel.app`
- **Redirect URLs**: add `https://<project>.vercel.app/**`

Sign-in uses the 6-digit code, so it does not depend on redirects. This only stops email links and the Site URL pointing at `127.0.0.1`.

## 9. Verify

| # | Check | Pass |
| --- | --- | --- |
| V1 | Open `https://<project>.vercel.app/sign-in`, enter a gmail address | UI refuses before any code is sent |
| V2 | Sign in with Dev's own @northeastern.edu address (the Supabase org login) | Code arrives as "Your sign-in code", app opens (new user, empty feed). This proves the hook, the template and the sender |
| V3 | Sign in as the demo student (below) | `/feed` shows the 13 seeded jobs; `/applications` shows every status |
| V4 | `/pair` → generate code; then `cd agent && uv run agent pair <code> --api-url https://<project>.vercel.app` | Device listed on `/pair`. The agent's `api._origin` accepts `https://` on any host, including `*.vercel.app`; plain `http://` only for localhost |
| V5 | `export NUWORKS_AGENT_SUPABASE_URL=https://<ref>.supabase.co NUWORKS_AGENT_SUPABASE_ANON_KEY=<publishable key>` then `uv run agent work --once` | Polls `/work` with no 401. The `/session` JWT and Storage path are proven at demo runbook C7 (first upload) |

**Demo student sign-in on hosted.** `demo.student@northeastern.edu` is not a real inbox, and the built-in sender would not deliver to it anyway. Get a one-time code without sending an email, using the admin API with the service key in the shell only:

```bash
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
```

```bash
cd supabase && SUPABASE_URL=https://<ref>.supabase.co node --input-type=module -e '
import { createClient } from "@supabase/supabase-js";
const c = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const { data, error } = await c.auth.admin.generateLink({ type: "magiclink", email: "demo.student@northeastern.edu" });
console.log(error ? error.message : data.properties.email_otp);'
```

```bash
unset SUPABASE_SERVICE_ROLE_KEY
```

On `/sign-in`, enter `demo.student@northeastern.edu`. The app sends a code that never arrives, which is fine. Type the printed 6 digits instead. The code is single-use and expires after the project's OTP expiry (1 hour by default). Generate a fresh one right before recording. If the app's own send hits the email rate limit, the printed code still works.

## 10. Keep it alive

- Supabase Free **pauses a project after about a week of low activity**. Data is kept. The dashboard shows a **Restore** button, and a restore takes a few minutes.
- Before grading, the showcase and recording: open the dashboard, confirm the project is **Active**, then sign in once on the Vercel URL.
- Vercel Hobby doesn't pause. No cron is configured yet (there is no `vercel.json`), so nothing keeps Supabase awake automatically.

## Out of scope today

Staging project and preview env, custom SMTP, Vercel Cron (outcome nudges, PDF cleanup), Web Push VAPID keys, CI deploy and migrations on merge. Each needs its own ticket.
