# Part 2: Playwright MCP

## Why this server

NUworks has no public API. P3's agent reads the same Symplicity JSON the portal uses, and the PRD splits Playwright into two roles: **Playwright MCP at development time** inside Claude Code to map NUworks, and the **Playwright Python library in production** with fixed, tested selectors. No LLM drives the browser in production. The MCP lets Claude look at the logged-in portal and answer research questions that would otherwise be manual DevTools work.

## Setup (how to reproduce)

Prereqs: Node 18+ (for `npx`) and Claude Code.

```bash
claude mcp add --scope project playwright -- npx @playwright/mcp@latest
```

This writes [`.mcp.json`](../../.mcp.json) at the repo root, so a teammate who clones the repo gets the same server. Claude Code asks once to trust project servers. Check it with:

```bash
claude mcp get playwright
```

Then:

1. Ask Claude to open `https://northeastern-csm.symplicity.com/students/app/home`.
2. The student completes Northeastern SSO and Duo **in that browser window themselves**. Claude never types credentials.
3. From then on Claude can call the portal's JSON endpoints with `browser_evaluate` and `fetch()`, which reuses the logged-in cookies.

Safety rules followed (from `docs/nuworks/RESEARCH-BRIEF.md`): read-only GETs only, no clicks, no typing into search boxes (keyword searches write saved-search entries), and nothing personal recorded. MCP snapshots go to `.playwright-mcp/`, which is gitignored.

## Demonstrated task: answer a PRD open question

PRD section 9 open question: *"Capture NUworks' filter definitions (`/api/v2/jobs/filters/students`) ... confirm co-op cycle is one of the filters."* The P3 filter step (FR-ONB-4) and the co-op cycle nudge (FR-ONB-6) both depend on it.

Steps Claude ran through the MCP (Dec 7, 2026):

1. `browser_navigate` to NUworks. It redirected to the sign-in page, and Dev logged in with SSO and Duo.
2. `browser_evaluate`: `GET /api/v2/auth/current-user` returned **200**, which confirms it works as the cheap session probe the spec assumes (FR-AGT-2).
3. `browser_evaluate`: `GET /api/v2/jobs/filters/students` returned **200**. The first summary guessed the wrong key names (`field`, `label`), so Claude printed one level of the real shape and re-ran.
4. `browser_evaluate`: read the options for `el_work_term` and `postdate`.
5. `browser_take_screenshot`: [`screenshots/mcp-nuworks-logged-in.png`](screenshots/mcp-nuworks-logged-in.png).

### Findings

- The response is a **flat array of 24 filter definitions**. Each has `field_key`, `field_type`, `field_name`, `field_type_options` (`picklist_options`, `required`, `picker_class`, sometimes `hierarchical`, `default_value`) and `unTranslatedLabelWithDomain`.
- Field types seen: `picklist`, `picklist_multi`, `monocheck`, `daterange`, `radiogroup`, and the empty type for `keywords`.
- **Co-op cycle is a filter: `el_work_term` ("Work Term")**, `picklist_multi`, 6 options, values like `2026 - Fall` and `2027 - Spring`, each with a 32-hex `id`. This answers the open question and confirms that FR-ONB-6 can read the saved cycle from NUworks' own filter.
- `postdate` ("Posted Date") is a `radiogroup` with options `_NULL_` Any time, `30` Past month, `7` Past week, `1` Past 24 hours; default `_NULL_`. These map straight onto our posted-within setting (spec allows 7, 14, 30 or 60; **14 and 60 are not native**, so the agent must filter those locally).
- `keywords` is in the list, but the agent must never send it (it writes recent searches to the student's account).

### What this enabled

Before the MCP, answering this meant opening DevTools, finding the request in the Network tab, copying JSON by hand and then removing anything personal. Here Claude read the live response itself, shaped it to keys and option labels only (no personal data leaves the page), fixed its own wrong guess about the schema, and turned the result into a design input (14 and 60 days need local filtering) in a few minutes.
