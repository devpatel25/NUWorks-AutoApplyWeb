# Design: from Tailor to submitted

Dec 4, 2026 · Dev Patel (brainstormed with Claude)

Scope: everything after the student taps **Tailor resume** on a job card, until the application is `submitted` or `failed`. Picks up where [2026-12-04-setup-and-job-feed-design.md](2026-12-04-setup-and-job-feed-design.md) stops. Relies on [PRD](../../PRD.md) and on Dev's NUworks research notes (kept locally, not committed). Where this conflicts with the PRD, this design wins and the PRD needs updating (section 8).

## 1. Intent

Once a student says a job is worth it, the agent produces every document the posting asks for, tailored and honest, lets the student review and fix them from the phone, and submits on NUworks after an explicit Approve. The student should never have to clean up NUworks by hand, lose their own documents, or babysit a network blip.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every document a posting requires is produced or supplied: resume, cover letter, work sample (generated), transcript (the student's own).
- Student reviews all documents on the phone, can redo any with a note or edit its text, then approves once.
- The NUworks 20-document cap never blocks the student, without touching their own documents.
- Transient failures recover without the student.

**Non-goals**
- Generating documents we can't make honestly (references lists, arbitrary forms). Those jobs say "Open on NUworks".
- Private GitHub repos.
- Version history of documents. Only the latest version is kept.

**Anti-goals**
- Any generated content not traceable to the student's profile, GitHub projects or manual entries (FR-TLR-5).
- Deleting a document the student uploaded themselves.
- Submitting a version the student hasn't seen.
- Submitting the same job twice, or hammering NUworks with retries (FR-APR-6, FR-AGT-8).

## 3. Constraints

- NUworks allows **20 documents**; the researched account held 19 of its own.
- **Dev:** a document deleted from NUworks does not affect applications already submitted with it. *Verify once on a real application before the reset logic ships.*
- **Dev:** a newly uploaded document can be used on an application right away (no "Pending Approval" wait). The agent still checks status after upload (section 5.6).
- Everything touching NUworks or `claude -p` runs on the laptop. The laptop is open most of the day; when it's asleep, work waits.
- $0, Supabase Free storage 1 GB.

## 4. Approaches considered

All picks are Dev's.

| Decision | Options | Picked | Why |
| --- | --- | --- | --- |
| Document cap | Reuse one agent slot · stop and report · ask per job which to delete · delete all 20 | **Agent deletes only its own uploads** | Student's own documents (resumes, transcript, cover letter) stay safe; fits the "never delete silently" rule. Dev's original "reset all 20" was narrowed to the agent's uploads. |
| Which documents are produced | Resume + transcript only, rest manual · also cover letters · hide multi-document jobs | **Every required document, one independent generator per type** | Dev: maximum jobs become one-tap. |
| Work sample source | Pick and wrap uploaded samples · write from profile · manual only | **Generated from the student's GitHub projects plus manual entries** | Real projects, so the content is traceable; manual entries cover non-GitHub work. |
| GitHub scope | Public only · public + private (OAuth) | **Public only** | No token to protect; manual entries cover private work. |
| "Other: See Job Description" | Map if clear, else manual · generic fourth generator · always manual | **Map if clear, else "Open on NUworks"** | Handles common cases, never guesses an unknown document. |
| Review screen | Approve/Skip only · redo with a note · edit text | **Both redo with a note and edit text** | Phone-friendly fix for small problems, full control when needed. |
| Submit failure | One quiet retry then ask · never auto-retry · retry until deadline | **One quiet retry, resume after re-login, else `failed` + Retry** | Recovers blips without hammering NUworks. |
| Status flow | — | **Approved by Dev** (section 6) | |

## 5. The design

### 5.1 What a posting needs

On Tailor, the agent re-fetches the job detail (`GET /api/v3/jobs/{id}`) and reads `documents_required[]`:

| Required type | Source |
| --- | --- |
| Resume | Resume generator |
| Cover letter | Cover letter generator |
| Writing / Work Sample or Portfolio | Work sample generator |
| Unofficial transcript | The student's transcript (5.4) |
| Other: See Job Description | The agent reads the description. If it clearly asks for one of the types above, use that. Otherwise the card shows "Needs: <what it asks for> (see posting)" and **Open on NUworks**; no Tailor. |

If any required document can't be supplied (for example a transcript is required but none was added), or `resume_mode` doesn't include `online`, the job gets the same "Open on NUworks" treatment, with the reason shown. *Claude's call.*

Where possible this check happens at scrape time so the card shows the right button before the student taps anything. *Claude's call*: the detail call already happens for filtering (setup design 5.4).

### 5.2 Generators

- **Three independent generators:** resume, cover letter, work sample. Each has its own `claude -p` prompt, its own JSON output schema, its own deterministic no-fabrication check, and its own renderer to PDF.
- Run only those the posting needs, **one after another** (not in parallel) to stay within the student's Claude seat limits. *Claude's call.*
- Job descriptions are untrusted input in every prompt (PRD section 7).
- **No-fabrication sources:** the structured profile, ticked GitHub repos, and manual project entries. Anything else in generated output blocks the render.

### 5.3 GitHub projects and manual entries

- Setup and Settings ask for a **GitHub username**. Public repos only, read without login.
- Per repo the agent reads: description, README, languages, topics, first and last commit dates. Not the source code. *Claude's call.*
- The student ticks which repos count (untick forks, coursework they shouldn't showcase, experiments). Only ticked repos are used. *Claude's call.*
- **Manual entries** for work not on GitHub use the same fields: title, what was built, tech, role, links.
- "Refresh from GitHub" re-scans on demand; no polling. *Claude's call.*
- Ticked repos and manual entries also feed the profile's Projects section, so all documents describe projects the same way. *Claude's call.*
- **The agent fetches from GitHub** (*Claude's call*): it is already online during setup (after pairing), avoids GitHub's unauthenticated rate limit on Vercel's shared IPs, and keeps the server from fetching anything (OWASP A10). It calls only `api.github.com` with the username as a path segment, then uploads repo summaries for the tick list. So the GitHub step sits after pairing in setup.

### 5.4 Transcript

- The student adds their transcript once, in setup or Settings.
- The agent uploads it to NUworks **once**, as the student's own document: tracked separately, never deleted by the cap reset. Every job needing a transcript selects that same document.
- The file stays on the laptop and NUworks. The web app stores only a "transcript added" flag and never previews it. *Claude's call* (personal data; keeps it out of Supabase).
- If the student already has a transcript on NUworks, they can point the agent at it instead of uploading. *Claude's call.*

### 5.5 Review screen

```
Data Analyst Co-op · Acme Corp            Deadline Dec 20
[ posting details ]

Resume          v1                 [ preview ]  [ Redo with note ] [ Edit text ]
Cover letter    v2 · "focus on Spark project"   [ Redo with note ] [ Edit text ]
Work sample     v1                 [ preview ]  [ Redo with note ] [ Edit text ]
Transcript      your file ✓

              [ Approve all ]        [ Skip ]
```

- **Redo with note:** one line of guidance; the agent regenerates only that document from the latest version plus the note, then pushes again.
- **Edit text:** edits the structured content (resume sections and bullets, cover letter paragraphs, sample sections), not the PDF. Save sends it to the agent to re-render.
- **Student edits are not blocked by the no-fabrication check.** They are the student's own words. The app warns instead: "Not in your profile: 'led a team of 10'. Keep it?" Generated text is still strictly checked.
- Only the latest version of each document is kept: a regenerated or re-rendered PDF overwrites the same Storage path, `{user_id}/{application_id}/{doc_type}.pdf`, so storage stays bounded. Previews are short-lived signed URLs from Supabase Storage.
- **Concurrency** (*Claude's call*): Redo and Edit are per document. While a document is regenerating, its own Redo/Edit buttons are disabled; other documents can still be redone or edited, and the agent works through requests one at a time.
- **Approve all** is disabled while any document is regenerating or re-rendering, and approves exactly the versions on screen. One Approve covers all documents (FR-APR-3).
- The server enforces this too: Postgres refuses Approve while any document has `pending_request` other than `none`, and at Approve stores each document's version in `applications.approved_versions`.
- If the laptop is asleep, the screen shows "Waiting for your laptop".

### 5.6 Submit

On Approve, the agent:
1. Checks that the current documents match `approved_versions` (same version per document, none pending). If not, `failed` with "documents changed after approval"; nothing is submitted.
2. Re-fetches the job detail: confirm `applied` is false, deadline not passed, still qualified, `resume_mode` includes `online`.
3. Checks the document cap (5.7) and frees slots if needed.
4. Uploads each generated PDF, records each new NUworks document id locally, and checks each upload is usable (not "Pending Approval"). If one is pending, `failed` with that reason.
5. Fills the Apply form with the uploaded documents and the transcript, submits, and reports `submitted`.

### 5.7 Document cap

- The agent keeps a **list of NUworks document ids it uploaded**. *Claude's call, changed from the conversation:* the list is stored in the app (per student, RLS), not only on the laptop, so a reinstall or new laptop doesn't orphan uploads that then fill the cap forever. A document id is not a credential or personal content; document names are never stored.
- Uploads happen only after Approve (5.6), and the agent submits one application at a time (FR-AGT-8), so at most one application is `submitting`.
- Before uploading, it reads `maxDocumentsAllowed` and the current count. If there isn't room, it **deletes all of its own tracked uploads at once**, except any belonging to the application currently `submitting`. Never a document not on its list, never the transcript.
- If there still isn't room (the student's own documents fill the cap), `failed`: "NUworks document limit full: delete some of your own documents", with Retry.
- Setup shows a one-time "Free some NUworks slots" step: how many of 20 are used, and a warning when fewer than about 3 are free. The student deletes their own documents themselves. *Claude's call.*

### 5.8 Failures and retry

- **Transient** (network error, NUworks slow or 5xx): one quiet automatic retry a few minutes later.
- **Session expired:** wait; the app shows "Log in to NUworks again on your laptop"; after re-login the agent continues on its own.
- **Anything else, or the retry fails:** `failed` with a readable reason and a **Retry** button.
- On retry, documents already uploaded for this job are reused, not uploaded again.

## 6. Status flow (approved by Dev)

```
new_match ──Tailor──▶ tailoring ──▶ pending_approval ──Approve──▶ approved ──▶ submitting ──▶ submitted
   │  ▲                  ▲                │                          ▲              │
   │  │                  └─Redo / Edit────┤                          └──Retry───────┴──▶ failed
   │  └─Restore (before deadline)─┐       │
   └──Skip──────────────────▶ skipped ◀──Skip
   tailoring ──▶ failed (generation error) ──Retry──▶ tailoring
   deadline passes before approval (new_match, tailoring, pending_approval, failed) ──▶ expired
```

- `tailoring` covers first generation, every Redo and every re-render after an Edit.
- Retry is the only way back from `failed`: a failed generation (`approved_at` null) returns to `tailoring`, a failed submit returns to `approved`. Same rule as the foundation plan's transition table.
- Restore (`skipped → new_match`) is allowed only before the deadline. The daily cron expires `failed` items whose deadline has passed.
- "Open on NUworks" jobs stay `new_match` with a badge and no Tailor action.
- Web app may do: Tailor, Skip, Restore, Redo, Edit, Approve, Retry. Agent may do: `tailoring → pending_approval | failed`, `approved → submitting → submitted | failed`. Enforced in Postgres, not only in app code.
- **Actor split** (*Claude's call*): the student's session writes through RLS, and an update policy only allows the web-app transitions. The agent never writes to the database directly. Its transitions go through `/api/agent/v1` routes, which call a `security definer` Postgres function that only allows the agent transitions. Both checks live in Postgres.
- **How the agent hears about work** (*Claude's call*): it subscribes via Realtime to its student's `applications` rows entering `tailoring` or `approved` (not only `approved`, as in the PRD). Redo notes and edited content ride on the `tailored_documents` row that the request marks as pending. Polling `/api/agent/v1` falls back for both.
- Double-submit guards: unique (`user_id`, `job_id`), plus NUworks' `applied` flag checked before submit.

## 7. Data and contract changes (approved by Dev)

- `application_status` enum gains `new_match` and `tailoring`.
- A `new_match` row lives in `applications` with no documents yet.
- `tailored_resumes` becomes `tailored_documents`: one row per document, with a type (resume, cover letter, work sample), structured content, PDF path, version, and the redo note if any.
- New per-student data: GitHub username, ticked repos, manual project entries, transcript-added flag.
- Contract: the agent learns of Tailor / Redo / Edit / Retry requests (Realtime, polling fallback as in the PRD); `POST /resumes` becomes `POST /documents`.
- Exact names and shapes are left to the builder, within these rules.

## 8. PRD and CLAUDE.md updates this needs

- FR-AGT-4: the agent no longer tailors every match; it tailors on request.
- FR-TLR-4/5/6: multiple document types; student edits warn instead of block.
- FR-TLR-7 (edit before approve): moves from P1 to P0.
- FR-AGT-5 and the "don't delete documents" rule: deleting the agent's *own* tracked uploads is allowed; the student's documents never.
- Section 5 data model and section 6 contract, per section 7 above.

## 9. Left to the builder

- Prompt wording, output schemas and renderers per generator.
- How the agent decides an "Other" request maps to a known type.
- Timing of the quiet retry.

## 10. Open

- Verify once that deleting an uploaded document leaves a submitted application intact (section 3).
- The real `POST /api/v3/jobresumes` body and the Apply form for multi-document postings are still unobserved (open in the local research notes).
