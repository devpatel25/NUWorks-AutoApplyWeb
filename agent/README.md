# NUworks agent

Local Python agent. Everything that needs NUworks or Claude runs here; NUworks logins and
Claude logins never leave this laptop.

## Commands

| Command                             | What it does                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `agent pair <code> --api-url <url>` | Pair with your account using the one-time code from the web app.                  |
| `agent login`                       | Log in to NUworks (SSO + Duo) in a visible browser; the session is saved locally. |
| `agent run [--once]`                | Scrape NUworks, score and upload new matches.                                     |
| `agent work [--once]`               | Tailor resumes when you tap Tailor, and submit what you approved.                 |

## Settings for `agent work`

Set these two environment variables (public values, shown in the Supabase project's API
settings; never use the service role key here):

- `NUWORKS_AGENT_SUPABASE_URL`: the project URL, for example `https://<ref>.supabase.co`.
- `NUWORKS_AGENT_SUPABASE_ANON_KEY`: the project's anon (public) key.

The agent uploads each tailored PDF to the private `resumes` bucket under your own
`{user_id}/` folder, using a 15-minute token from the app. A missing value is reported at
start-up with the variable name.

`agent work` also needs Claude Code (`claude -p`) to work on your account, and a saved
NUworks session (`agent login`).

## Local state

Under `~/.config/nuworks-agent/` (override with `NUWORKS_AGENT_HOME`), mode 0600: the
device token, the NUworks session, `work_state.json` (NUworks documents the agent uploaded,
and the application currently being submitted). If the agent stops mid-submit, the next
`agent work` checks NUworks first: if the application went through it reports submitted,
otherwise it reports failed so you can tap Retry. It never resubmits on its own.
