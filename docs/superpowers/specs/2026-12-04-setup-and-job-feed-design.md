# Design: first-run setup and the job feed (up to Tailor / Skip)

Dec 4, 2026 · Dev Patel (brainstormed with Claude)

Scope: what a student sees from the first time they open the product until they tap **Tailor resume** or **Skip** on a job. Everything after Tailor (resume review, the NUworks document cap, submit, failures) is a separate design, still to be brainstormed. See [PRD](../../PRD.md) for the whole product. The NUworks facts this relies on come from Dev's Playwright MCP research notes, which are kept locally and not committed (they describe a real account).

## 1. Intent

A Northeastern student sets the product up once and then gets a sorted feed of fresh NUworks postings that match what they care about, on their phone, without configuring anything again. From each card they decide in one tap whether the job is worth a tailored resume. This serves PRD goal 1 (apply within hours of a posting going live) and goal 3 (hours saved).

## 2. Goals, non-goals, anti-goals

**Goals**
- One-time setup. Filters are chosen once and remembered; reopening the app goes straight to the feed.
- Filters offer what NUworks itself offers.
- Every surfaced job is scored against the student's profile and the feed is sorted by that score.
- Each job card has exactly two actions: **Tailor resume** and **Skip**.
- After setup, a push notification means "this posting just went live and matches".

**Non-goals (this design)**
- Anything after Tailor: review, approval, upload, submit, the document cap.
- Catching postings while the laptop is asleep or closed. The student's laptop is open most of the day; the agent catches up when it wakes. Accepted gap.
- LLM-based scoring.

**Anti-goals (would make this a failure even if it works)**
- A low score hiding a good job. The score sorts; it never filters.
- A burst of notifications on day one.
- The feed going quietly empty because a saved filter went stale.
- NUworks credentials or session state leaving the laptop (PRD section 7).

## 3. Constraints

- **NUworks has no third-party login.** There is no "sign in with NUworks" redirect back to another site, and the PRD forbids NUworks sessions reaching the web app or Supabase. So NUworks SSO + Duo happens only in the local agent's browser on the laptop. The web app cannot talk to NUworks at all.
- **Two halves** (PRD section 3): the web app on Vercel (identity, profile, filters, feed, push) and the local Python agent on the laptop (NUworks login, scrape, score, later tailor and submit), joined by Supabase and the `/api/agent/v1` contract.
- $0 to run: Vercel Hobby (cron once a day), Supabase Free.
- Polite automation (FR-AGT-8): one session, randomized delays, configurable interval.

## 4. Approaches considered

Each was a choice put to Dev; the pick is his.

| Decision | Options | Picked | Why |
| --- | --- | --- | --- |
| After Tailor | **A. Two taps:** Tailor → review PDF → Approve → submit. **B. One tap:** Tailor means tailor and submit. | **A** | Student sees every resume before an employer does; keeps "approval-gated auto-submit" honest (FR-APR-3). |
| What the score does | Sort only · hide below a cutoff · display only | **Sort only** | Filters already cut noise; hiding by a rough score risks missing good jobs, against goal 1. |
| How the score is computed | Keyword overlap · `claude -p` per job | **Keyword overlap** | Instant, free, explainable ("matches SQL, Python"); `claude -p` at 10–30 s per job eats the student's Claude seat limits. Claude's effort is saved for jobs the student taps Tailor on. |
| First scrape | All open matches · only new from now on · backlog listed quietly | **Last 30 days, silently** | Dev's call: a default "posted within 30 days" window bounds day one; those jobs fill the feed with no pushes. |
| Stale co-op cycle filter | Do nothing · nudge when the cycle has passed · drop the cycle filter | **Nudge** | Cheap, and stops the feed going quietly empty. |
| Web app login | Microsoft sign-in · email magic link · 6-digit email code | **6-digit email code** (changes FR-ONB-1) | Dev: less setup than registering a Microsoft (Entra) app, and no risk of Northeastern's tenant blocking third-party consent. A code typed into the app signs in the installed PWA itself; a magic link would open the phone's browser instead. |
| Filter set | NUworks' filters only · NUworks' filters plus the PRD extras | **NUworks + extras** | Check interval and quiet hours are needed anyway (FR-AGT-8, FR-APR-1); exclusions are cheap and NUworks lacks them. |
| Filter changed later | Re-scan the window silently · new postings only | **Re-scan silently** | Widening a filter should fill the feed, not leave it looking empty. |
| Push during quiet hours | Hold until quiet hours end · drop | **Hold** | A dropped push can mean a missed fresh posting, against goal 1. |
| Tailor-first status change (5.8) | Approve now · defer | **Deferred, then approved** | Approved once the post-Tailor half was designed. |

## 5. The design

### 5.1 Two logins, each once

| Login | Where | Purpose | Repeats when |
| --- | --- | --- | --- |
| 6-digit email code (Supabase Auth email OTP, @northeastern.edu only) | Web app | Identify the student; owns every row via `user_id` | Supabase session ends |
| NUworks SSO + Duo | Agent's visible Chrome on the laptop | Let the agent act on NUworks | NUworks session expires |

**Email code login details.**
- The sign-in screen refuses any address not ending in `@northeastern.edu` before sending a code. Server-side, a Supabase "before user created" auth hook refuses to create any other account, so calling Auth directly with the anon key doesn't get around the UI. `profiles.email` is copied from `auth.users.email` by a trigger (never written by the client) and keeps its domain check as a last guard (FR-ONB-1).
- Supabase Auth email OTP (`signInWithOtp` + `verifyOtp`), with the email template showing the code (`{{ .Token }}`), not a link.
- **Custom SMTP is required.** Supabase's built-in sender only mails the project's own team members, at 2 emails an hour. *Claude's call:* a free SMTP sender (for example a dedicated project Gmail account with an app password), credentials only in the Supabase dashboard, never in git. Must stay $0.
- Supabase defaults apply: 60 seconds between code requests per user, codes expire.

Pairing links the two: the web app shows a 10-minute single-use code, `agent pair <code>` trades it for a device token tied to the student's `user_id` (FR-ONB-3). From then on the agent never needs the web app login.

### 5.2 Setup order

```
Web app   1. Sign in: enter @northeastern.edu email → type 6-digit code
          2. Profile (the "base resume": structured profile, FR-TLR-1)
          3. Install PWA, allow push
          4. Pair laptop  → shows code
Laptop    5. agent pair <code>
          6. Chrome opens → student does NUworks SSO + Duo → session saved locally
          7. Agent fetches NUworks filter definitions → uploads them to the app
Web app   8. Filter wizard: NUworks filters (from those definitions), then an
             extras step: posted within (30 days), excluded keywords and
             companies, check interval, quiet hours
Laptop    9. First scrape (silent)
          → setup done; pushes on from here
```

Filters come after the NUworks login, as Dev first described, for a technical reason too: the filter options come from NUworks (`GET /api/v2/jobs/filters/students`), only the logged-in agent can fetch them, and the web app can only show them once the agent has uploaded them. *Claude's call*, flagged for Dev: this puts filters at step 8, not step 2.

Setup progress persists between sessions (FR-ONB-2). Reopening the app after setup goes straight to the feed.

### 5.3 Filters

- Options mirror NUworks' own filter definitions as fetched by the agent. Stored as a per-student snapshot; refreshed by the agent when it changes.
- Plus our extras (Dev's call), which NUworks lacks or which only we need: **posted within N days** (default **30**, editable 7 / 14 / 30 / 60; *Claude's call* that it is editable), excluded keywords, excluded companies, check interval (FR-AGT-8), quiet hours (FR-APR-1). These replace the PRD's `search_configs` fields that NUworks' own filters don't cover.
- Saved once, editable later in Settings. *Claude's call* that it is editable rather than locked.
- NUworks' typed-search query parameters are not yet captured (open in the local research notes). Until they are, the agent lists postings broadly and applies the saved filters locally. Builder's choice to switch to server-side search once captured.

### 5.4 Scraping

- **First scrape:** page through the job list newest first, stop at the first posting whose `postdate` is older than the "posted within" window.
- **Every later run:** stop at the newest posting already seen. Only new postings count; the window matters only on day one.
- **After a filter change** (Dev's call): the agent re-scans the posted-within window as on day one; newly matching postings land in the feed with no pushes. The "newest seen" marker is reset per filter change.
- **Detail calls** (*Claude's call*): the job list lacks some fields (major, co-op cycle live only in `GET /api/v3/jobs/{id}`). Filter on list fields first, then fetch detail only for postings that pass, one at a time with randomized delays (FR-AGT-8).
- **Research dependency before build:** capture the response of `GET /api/v2/jobs/filters/students` and the typed-search query parameters. Confirm co-op cycle is one of NUworks' filters (the cycle nudge in 5.6 assumes it).
- De-duplicate by NUworks `job_id` (FR-AGT-3).
- **Hidden, never shown:** postings NUworks marks `qualified: "Not Qualified"` (Apply is disabled for them), and postings past their deadline (FR-APR-7). *Claude's call* on hiding Not Qualified.
- Before each run the agent checks the NUworks session (`GET /api/v2/auth/current-user`). If it has expired, it reports that through the heartbeat and the web app shows "Log in to NUworks again on your laptop" instead of failing silently. *Claude's call.*

### 5.5 Scoring

- Deterministic keyword overlap between the student's profile (skills, plus terms from experience and projects) and the posting's title, description (HTML stripped) and qualifications.
- Output per job: a score from 0 to 100 and the list of matched terms. The card shows both.
- Used only to sort the feed, highest first. Never hides a job, never triggers any action.
- Computed by the agent (it holds the job text and the profile) and uploaded with the job. A pure, unit-tested function.
- **Job text is plain text** (Dev's call): the agent strips HTML from the scraped title, employer and description before upload, and the web app renders them as text, never as HTML. The job `url` must be https on host `northeastern-csm.symplicity.com`; the contract rejects anything else (see [api-contract.md](../../api-contract.md)).
- The exact formula, normalization and synonym handling are left to the builder, within those rules.

### 5.6 Notifications

- Day-one jobs (the first scrape) are **silent**: they fill the feed, no pushes.
- Pushes are enabled only once setup is finished and the first scrape is done. After that, one push per new matching posting (FR-APR-1).
- **Quiet hours** (Dev's call): a job that goes live during quiet hours enters the feed at once, but its push is held and sent when quiet hours end, as one summary push if several piled up. *Claude's call* on the sender: the web app flushes held pushes on the agent's first upload or heartbeat after quiet hours end, so no extra cron is needed.
- Re-scans after a filter change are silent, like day one.
- **Co-op cycle nudge:** when the saved co-op cycle's term has passed, the daily cron sends a push and the app shows a banner ("Your filter is for Spring 2027. Update it?").

### 5.7 The job card and its actions

```
Data Analyst Co-op · Acme Corp · Boston
Score 82 — matches: SQL, Python, Tableau
Deadline Dec 20
[ Tailor resume ]   [ Skip ]
```

- **Tailor resume:** hands the job to the agent to tailor. What follows (review the PDF, Approve, submit) is the next design.
- **Skip:** the job moves to a **Skipped** tab and can be restored (`skipped → new_match`, a web transition) until its deadline. After the deadline, Postgres refuses the restore. A skipped job never returns as a new card on later scrapes. *Claude's call.*

### 5.8 Status changes this needs (**approved by Dev**, final version in the post-Tailor design)

Approved in [2026-12-04-tailor-to-submit-design.md](2026-12-04-tailor-to-submit-design.md) sections 6 and 7, which supersede the sketch below. A `new_match` row lives in `applications` with no documents yet.

The PRD's status machine starts at `pending_approval` because the agent tailors every match automatically. With the Tailor tap first, the flow gains two states in front:

```
new_match ──Tailor──▶ tailoring ──▶ pending_approval ──Approve──▶ approved ▶ submitting ▶ submitted | failed
    └──Skip──▶ skipped                    └──Skip──▶ skipped
```

This changes the `application_status` enum, the PRD's status rules (web app may move `new_match → tailoring | skipped`), and the API contract (`POST /resumes` no longer follows automatically from `POST /jobs`). Per CLAUDE.md, contract and migration changes need Dev's approval before code.

It also needs new data, names left to the builder:
- per job: score, matched terms;
- per student: NUworks filter-definition snapshot, `posted_within_days`, whether setup and the first scrape are done, when the cycle nudge was last sent, held pushes waiting for quiet hours to end, a filter version (so a change triggers a re-scan).

## 6. Left to the builder

- Scoring formula and term extraction (5.5).
- Storage shape of the filter-definition snapshot and how often the agent refreshes it.
- Mapping a co-op cycle label (e.g. "2027 - Spring") to the date it counts as passed.
- Feed layout details beyond the card sketch.

## 7. Open, outside this design

- Everything after Tailor: review screen, NUworks document cap (20 allowed, 19 used on the researched account), upload approval, submit, failures. Next brainstorm.
- Email sender for login codes (below).
