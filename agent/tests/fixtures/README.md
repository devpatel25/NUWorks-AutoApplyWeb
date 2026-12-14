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

## Submit-flow fixtures (D0, #43)

Also **synthetic** (`"_synthetic": true`), hand-trimmed from notes taken during one
real submit: key names and shapes are observed, every value is invented (fictional
job, fake 32-hex ids, no names, emails, headers or tokens). The `student{}` block of
the submit response is dropped on purpose (PII).

| File                                         | What it models                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `submit_jobresumes_request.json`             | `POST /api/v3/jobresumes` body: `{position, resume}`, `resume` = chunk-upload `file_id`.                |
| `submit_jobresumes_response.json`            | Its 200 response (trimmed).                                                                             |
| `submit_chunk_upload_response.json`          | `POST /api/v3/files/chunk-file-upload` response (`file_id`).                                            |
| `submit_student_documents_post_request.json` | `POST /api/v3/student/documents?document_processed=true` body.                                          |
| `submit_documents_list.json`                 | `GET /api/v2/student/documents?all=1` metadata plus one record (cap check, `approved=1` on new upload). |
| `submit_my_application.json`                 | `GET /api/v3/jobs/{id}/my/application` after submit.                                                    |
| `job_detail_qualified_empty.json`            | Detail with `qualified: ""` for a posting the student does not qualify for.                             |
