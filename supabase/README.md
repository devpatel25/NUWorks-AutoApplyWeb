# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Demo seed (FR-ONB-2)

Fictional student, 13 postings and one application per status and outcome. Local or staging only:

```bash
# local stack (DB url from `supabase status`, not printed here)
SEED_TARGET=local SEED_DATABASE_URL=<local db url> pnpm --filter @nuworks/supabase-tests seed
# staging: the project ref must appear in the host (db.<ref>.supabase.co) or the username (postgres.<ref>).
# Hosted URLs need ?sslmode=require. The guard trusts that the ref you name is staging.
SEED_TARGET=staging SEED_STAGING_REF=<project ref> SEED_DATABASE_URL='<owner url>?sslmode=require' pnpm --filter @nuworks/supabase-tests seed
```

Rerunning replaces the demo student's rows, including devices, pushes, agent events, pairing codes and filter snapshots. The status guard is switched off only inside the seed transaction.

`SEED_DEMO_EMAIL` (optional, must end in `@northeastern.edu`) seeds the demo data onto an inbox you control on hosted, so you can sign in with a real code. Seed BEFORE ever signing in with that address there, and use a separate address (for example a `+demo` alias), never the account used for the real run: each reseed overwrites that account's profile and deletes its rows.

### Sign in as the demo student (local)

The seed creates the demo student as a real Supabase Auth user (`demo.student@northeastern.edu`, with an email identity), so the normal 6-digit sign-in works and the code lands in the local mail inbox. There is no password and nothing to change on staging or production: the seed guard still refuses anything but a local or named staging database, and the seed never runs in the app.

```bash
supabase start
SEED_TARGET=local SEED_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pnpm --filter @nuworks/supabase-tests seed
```

1. Point `apps/web/.env.local` at the local stack: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the publishable key from `supabase status`. Then `pnpm --filter @nuworks/web dev`.
2. Open the app, sign in with `demo.student@northeastern.edu`.
3. Open the local inbox at http://127.0.0.1:54324 and type the 6-digit code from "Your sign-in code".

You land on the feed with 13 jobs and an application in every status. Local Auth allows 2 emails an hour (`rate_limit.email_sent`); if you hit it, wait or `supabase stop && supabase start`. Rerunning the seed also repairs a demo user created by an older seed.
