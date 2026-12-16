# Hosted setup runbook (#52)

Puts the app on one Supabase Free project and one Vercel Hobby project, with a 2-hour cap. **Dev does every account, dashboard and key step personally.** This file has names and commands only: no keys, no URLs with passwords, no refs.

**Scope (honest line, reusable in the README).** The deployed app runs on a single Supabase project and is used with Dev's own real account and real data. The fictional seeded demo stays on the local stack only. A separate clean prod project and other students signing in are future work (PRD §5). Every Approve on the hosted app is a real NUworks submit.

Sources: `supabase/config.jsonc`, `supabase/migrations/`, `supabase/seed/` (`run.ts`, `guard.ts`, `apply-seed.ts`), `process.env.*` reads in `apps/web/src`, `agent/src/nuworks_agent/api.py`, `docs/demo-runbook.md` (Part D needs this file).

**Secrets rule for every step.** Paste a secret into the shell with `read -rs NAME` (no echo, nothing in shell history) and `export NAME`, never as an inline `NAME=value` on the command line, and never into a file in the repo. Close the terminal when done. `apps/web/.env.local` stays local-only and is not used here.

```bash
read -rs SOME_SECRET && export SOME_SECRET   # example pattern
```

## 0. Before you start

- Supabase CLI installed (`supabase --version`; 3.x tested locally), logged in: `supabase login` (opens a browser).
- `pnpm install` done in this repo, on an up-to-date `main`.
- `cd agent && uv sync` done, for step 11.
- `claude -p "hi"` works on your account (the agent checks this at startup, FR-AGT-7).

## 1. Create the Supabase project

1. https://supabase.com/dashboard → **New project**. Organization: yours (Free plan). Name: `nuworks-autoapply`. Region: East US. Generate a strong **database password** and keep it in your password manager (you need it in step 2).
2. Wait until the project is healthy (about 2 minutes).
3. Write down (not in the repo) the **project ref**: the subdomain in `https://<ref>.supabase.co`, also shown under **Project Settings → General**.

Staging is skipped today. This one project is the hosted stack and is **not seeded** (step 6). Only Dev's own account signs in to it: no other real students until custom SMTP and a clean prod project exist.

## 1b. JWT check (do this before anything else)

This is the riskiest step, so it goes first. `POST /api/agent/v1/session` signs the agent's 15-minute token with **HS256** and `SUPABASE_JWT_SECRET`, with no `iss` claim (`apps/web/src/lib/agent-jwt.ts`). Realtime and Storage accept that token only if the project still trusts its legacy HS256 secret.

1. **Project Settings → JWT Keys**.
2. Open the **Legacy JWT Secret** tab. Pass: a secret is shown and can be revealed, and it is not marked revoked. If the page offers **Migrate JWT secret**, that is fine: migrating keeps the legacy secret as a trusted key. Do not revoke it.
3. Fail: there is no legacy secret, or it is revoked and only asymmetric (ECC/RSA) keys are listed. **Stop and report to the maintainer.** The fix is a code change to `agent-jwt.ts`, not a dashboard setting. Without it, the agent's Storage upload (demo runbook C7) and Realtime break.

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

- **Precondition (check before step 9):** the built-in sender only mails Supabase team-member addresses, 2 per hour. Confirm the email of your Supabase account (dashboard → Account Preferences) is the same @northeastern.edu address you will sign in with. Dev confirmed it is.
- **Today (default): built-in sender.** It only delivers to members of the Supabase organization, at about 2 emails an hour. It works for Dev's real @northeastern.edu address because that is the Supabase account's team email; classmates and the partner do not receive codes.
- **Later: custom SMTP** (needed before anyone else signs in, PRD section 3). **Authentication → Emails → SMTP Settings** → enable custom SMTP with a free sender's host, port, user, password and a sender address. Credentials live only in the dashboard. Domain verification can take longer than today's cap, so it is out of scope for today.

**4c. Rate limit.** **Authentication → Rate Limits** shows the email limit. With the built-in sender it is fixed; with custom SMTP, raise it from the default only temporarily if testers hit it, then reset it to the default (a higher limit weakens brute-force and abuse protection).

## 5. Storage bucket

Nothing to click. Migration `20261204000003_supporting_tables.sql` creates the private `resumes` bucket (5 MB limit, `application/pdf` only) and its policies `resumes_select`, `resumes_agent_insert` and `resumes_agent_update`.

Check: **Storage** shows `resumes` marked **Private**, and **Storage → Policies** lists the three policies.

## 6. Never seed the hosted project

**Never seed the hosted project.** The seeded demo student (fictional jobs and applications in every status) is for the local stack only. The hosted project holds Dev's real account and real data, and the seed script replaces a student's rows. Do not run `pnpm --filter @nuworks/supabase-tests seed` with `SEED_TARGET=staging` against it, and do not set `SEED_DATABASE_URL` in the shell used for this runbook. Nothing in this runbook needs the seed.

## 7. Vercel project

1. https://vercel.com/new → **Import** the GitHub repo (Hobby).
2. **Root Directory**: `apps/web`. Framework: Next.js (auto). Keep **Include files outside the root directory** on: the app imports `@nuworks/contract` from `packages/contract`. Install and build commands: defaults (pnpm is detected from the root `pnpm-lock.yaml`). No `vercel.json` needed. **Node.js Version** (Settings → Build and Deployment): 22.x or newer, since the root `package.json` requires `node >=22.12`. A clean-install build passes.
3. **Environment Variables**, for **Production** only (previews must not point at this project). These names are every `process.env.*` the app reads:

| Name | Value from Supabase | Exposed to browser |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | yes (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Project Settings → API Keys**: legacy `anon` key | yes (public) |
| `SUPABASE_URL` | same `https://<ref>.supabase.co` | no |
| `SUPABASE_SERVICE_ROLE_KEY` | **API Keys**: legacy `service_role` key. Mark **Sensitive** | **no, never `NEXT_PUBLIC_`** |
| `SUPABASE_JWT_SECRET` | **Project Settings → JWT Keys → Legacy JWT Secret** (reveal and copy). Mark **Sensitive** | **no** |

Use the legacy `anon` and `service_role` key values (the **Legacy API Keys** tab), not the new publishable/secret key format, since step 1b relies on the legacy secret. The service role key and JWT secret go to the Vercel server env only. They never go to the agent, the browser or the repo.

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
| V2 | Sign in with Dev's real @northeastern.edu address (the Supabase account's team email) | Code arrives as "Your sign-in code", app opens (new user, empty feed). This proves the hook, the template and the sender |
| V3 | `/pair` → generate code; then pair as in step 11 | Device listed on `/pair`. The agent's `api._origin` accepts `https://` on any host, including `*.vercel.app`; plain `http://` only for localhost |

V4 (agent connectivity) runs after step 11, because `agent work` needs the pairing, the NUworks login and `claude -p` first.

**Sign-in on hosted.** Sign in on `https://<project>.vercel.app/sign-in` with your real @northeastern.edu email. The built-in sender delivers it because that address is the Supabase account's team email; the limit is 2 codes per hour, so do not retry in a loop. **If V2 fails** (no code arrives), the address you used is probably not the Supabase account's team email, because the built-in sender mails nobody else. Do not keep retrying, since each try spends one of the 2 codes per hour: check the email under Account Preferences, or set up custom SMTP (step 4b). Do not use the service role key to mint codes.

## 10. Fill in the hosted account

The hosted account starts empty. Before the first Tailor, finish `/setup`, then `/profile` (your real profile), then `/filters` (and `/projects` if you use GitHub projects). Otherwise the agent would score and tailor from an empty profile.

## 11. Agent setup (hosted)

**Never run the local and hosted agents at the same time.** It is one NUworks account: FR-AGT-8 forbids parallel NUworks sessions and the document cap is per account. Stop one before starting the other.

The hosted and local agents must not share state. Each `NUWORKS_AGENT_HOME` has its own NUworks login, state and device token, so run `agent login` once per home. Use a separate home folder for each: hosted `~/.config/nuworks-agent-hosted`, local `~/.config/nuworks-agent-local` (set `NUWORKS_AGENT_HOME` to the matching one in every shell before running `agent`).

```bash
export NUWORKS_AGENT_HOME=~/.config/nuworks-agent-hosted
cd agent
uv run agent pair --api-url https://<project>.vercel.app <code>
uv run agent login
```

The pairing code comes from `/pair` on the Vercel URL. `agent login` opens a visible browser for NUworks SSO and Duo.

The agent's `work` command also needs the project's public URL and anon key `NUWORKS_AGENT_SUPABASE_URL` (`https://<ref>.supabase.co`) and `NUWORKS_AGENT_SUPABASE_ANON_KEY` (the legacy `anon` key). Set them in the same shell as `NUWORKS_AGENT_HOME`.

**V4: connectivity and session check.** In the same shell (hosted `NUWORKS_AGENT_HOME`, both Supabase variables set), run `uv run agent work --once --dry-run`. Pass: it polls `/work` with no 401 and opens your NUworks session, and no application is `approved` (see the warning below). It runs the `claude -p` check and opens NUworks first, so do it after `agent login`. The `/session` JWT and Storage path are proven at demo runbook C7 (first upload).

`--dry-run` is not a full Tailor/Approve rehearsal: it skips recovery and tailoring, only reads `/work`, and reports nothing to the app.

**Run `--dry-run` only while no application is `approved`.** Then it is a connectivity, session and `/work` check. If an application is already approved, a dry run still uploads its resume PDF to NUworks (the upload step has no dry-run guard; only the final Apply and deletes do) and then cancels the Apply modal. That document is tracked in the agent's local state only (in the home folder, not reported to the app), so a later real run's cap reset may delete it. Slots are limited (20 per account, see [nuworks-research.md](nuworks-research.md)), and what a 21st upload does is untested, so check your document count first. With an approved application, use `uv run agent nuworks-check <job_id>` instead (without `--pdf` it sends nothing and makes no app calls).

Drop `--dry-run` only when you mean to submit: **every Approve on hosted is a real submit** to NUworks with your real account.

## 12. Keep it alive

- Supabase Free **pauses a project after about a week of low activity**. Data is kept. The dashboard shows a **Restore** button, and a restore takes a few minutes.
- Before grading, the showcase and recording: open the dashboard, confirm the project is **Active**, then sign in once on the Vercel URL.
- Vercel Hobby doesn't pause. No cron is configured yet (there is no `vercel.json`), so nothing keeps Supabase awake automatically.

## Out of scope today

Staging project and preview env, a clean prod project, other students signing in, custom SMTP, Vercel Cron (outcome nudges, PDF cleanup), Web Push VAPID keys, CI deploy and migrations on merge. Each needs its own ticket.
