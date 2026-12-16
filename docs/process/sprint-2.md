# Sprint 2: Build and release (Dec 10 to Dec 16, 2026)

Source: [GitHub Project board 2](https://github.com/users/devpatel25/projects/2), milestones `Agent` (due Dec 12), `Web app` (due Dec 14) and `Release` (due Dec 16), PRD section 9, merged PR history.

## Planning

**Goal.** A real run end to end on Dev's own account: find a posting, tailor, Approve on the phone, agent submits, applications and analytics update. Then record the video, run the hosted app on the real account and finish the README.

**Issues pulled**

| Area | Issues |
| --- | --- |
| Agent (D1 to D10) | #44 device-token auth, #45 `/pair` and `/session`, #46 `/config`, `/jobs`, `/heartbeat`, #47 `agent pair` and `agent run`, #48 `/work`, `/documents`, status, #49 resume generator, #50 submit, #51 work loop, #75 Playwright adapter, #76 wire the runner |
| Web app (W1 to W5) | #8 scaffold, #9 email-code sign-in, #10 setup wizard, #11 profile editor, #56 pairing screen, #57 feed, #58 review screen, #59 applications list, #100 outcome marking, #101 analytics page, #107 Redo and Edit text (in review) |
| Infra | #52 hosted Supabase and Vercel (I1), #53 seed script (I2), #54 E2E smoke (I3) |
| Added mid-sprint | #104 outcome rule (needs migration), #105 seed setup step, #110 first-scrape 429, #114 heartbeat from the work loop, #116 uploads route |

**Standups (Kunal, frontend).** Built from Kunal's commits, PRs and reviews; times are Eastern. Days with no repo activity are left out.

| Day | Done | Next | Blockers |
| --- | --- | --- | --- |
| Dec 12 | Profile and manual-project schemas, profile form, `POST /api/profile` and the `/profile` page (FR-TLR-1), all red then green. Opened #18 and #19. Commented on #16. | Sign-in and the setup wizard. | Stacked foundation PRs (#15, #16) still open, so the web screens wait for their shapes. |
| Dec 13 | Fixed profile review notes. Built sign-in with a 6-digit code (FR-ONB-1, #61) and the setup wizard (FR-ONB-2, #62). Reviewed #15, #22, #24 and #30. That night: the feed (#83), applications list (#84), review screen (#85), pairing screen (#86) and profile save (#87). | Get the five screen PRs reviewed. | Waiting on review of #83 to #87. |
| Dec 14 | Review fixes on #83 to #87; all merged. | Outcomes, analytics, Retry, filters. | None |
| Dec 15 | README (#99). Outcome marking (FR-ANL-2, #100), analytics page (FR-ANL-4, #101), Retry (FR-APR-8, #102), filters page (FR-ONB-4, #103). That night: fixed the demo student stuck in setup (#106, from #105). Opened Redo and Edit (FR-TLR-7, #107), projects page (FR-TLR-8, #108), transcript switch (FR-TLR-9, #109), laptop status banner (FR-AGT-6, #111) and co-op cycle filter (FR-ONB-6, #112). | Menu on every screen, reviews of the agent fixes. | None |
| Dec 16 | Menu on every screen (FR-APR-2, #120). Reviewed #117, #118 and #119. Fixed Dev's review notes on #107, #109 and #111. Analytics breakdown (FR-ANL-5, #121), README update (#122). Reviewed the hosting guide (#124) twice and #126. | Merge the open web PRs, record the video, submit. | #107, #109, #111, #120, #121 and #122 waiting on review; hosted deploy (#52) is Dev's. |

## Retro

**What went well**

- About 40 commits (nearly 60 with merges) landed on `main` on Dec 15 alone. The agent side (#64 to #82) was merged Dec 13 to 14, so the web screens (#83 to #103, Dec 14 to 15) had a working API to build against.
- The demo path audit found real blockers before the recording, and each one became an issue with a red test first.
- Analytics and outcome marking merged (#100, #101), so all four success metrics are on the analytics page.
- CI gates (gitleaks, CodeQL, pgTAP, `pip-audit`, E2E) ran on every PR from #23 on.

**What went badly**

- **429 on the first scrape (#110, fixed by #117).** The agent uploaded 5 jobs per request with no pause, and the server rate limit is 60 requests a minute per device. With more than 300 postings the first scrape could never finish. Found in a dry run against real NUworks on the evening of Dec 15 (ET), not in tests. Fix: pace batches and honor `Retry-After`.
- **Uploads blocker (#116, fixed by #119; the issue closes after the rehearsal shows `submitted`).** The agent's `/uploads` call 404ed because the route did not exist, so a real submit never reported `submitted` and the app stayed on `submitting`. The contract had the schema (`UploadsRecordRequest`) but no route. Found in the demo-path audit the same evening of Dec 15 (ET), 35 minutes after #110 was opened.
- **Seed and app disagreed (#105, fixed by #106).** The seed wrote `setup_step = 'done'` but the app expects `'feed'`, so the demo student was stuck in the setup wizard.
- **CI red on `main`-bound PRs (#92).** An applications-view test broke when jobs became embedded in the query.
- **Not finished by the deadline:** hosted deploy (#52, still "Sprint ready"; runbook in PR #124), push alerts (FR-APR-1), the daily cron, transcript upload (FR-TLR-9) and Redo/Edit text (FR-TLR-7, PR #107 in review).

**Lesson.** Run the whole path against the real site earlier. #110 was found only by a dry run against real NUworks; #116 by auditing the demo path in code. Unit tests passed in both cases, and one contract schema had no route behind it.
