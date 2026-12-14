# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Demo seed (FR-ONB-2)

Fictional student, 13 postings and one application per status and outcome. Local or staging only:

```bash
# local stack (DB url from `supabase status`, not printed here)
SEED_TARGET=local SEED_DATABASE_URL=<local db url> pnpm --filter @nuworks/supabase-tests seed
# staging: name the host exactly; anything containing "prod" is refused
SEED_TARGET=staging SEED_STAGING_HOST=<db host> SEED_DATABASE_URL=<owner url> pnpm --filter @nuworks/supabase-tests seed
```

Rerunning replaces the demo student's rows. The status guard is switched off only inside the seed transaction.
