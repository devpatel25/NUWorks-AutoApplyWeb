# Synthetic `/api/v2/jobs` fixtures

Every file here is **synthetic** (`"_synthetic": true`), hand-built to match the
shape of NUworks' `GET /api/v2/jobs` response. Nothing is recorded from NUworks:
employers and titles are fictional, `job_id`s are made-up 32-hex values
(`f"{n:032x}"`), and there are no names, emails, student IDs, cookies or tokens
(PRD section 5 seed rule).

| File                                     | What it models                                                                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `jobs_page_1.json` .. `jobs_page_3.json` | Newest-first (`sort=!postdate`) pages, Dec 11 to Oct 20 2026. Job 2 is `Not Qualified`, job 3 is `Applied`, job 4 repeats on pages 1 and 2, jobs 7 and 8 share Dec 8, job 6 has no `jobs_iso_times` (postdate fallback). |
| `jobs_past_end.json`                     | A page past the end: `total: 0`, `models: []`.                                                                                                                                                                           |
| `jobs_suspicious_empty.json`             | Page 1 with `total: 0` and `metadata.currentSort: []` (NUworks silently rejected a param).                                                                                                                               |
