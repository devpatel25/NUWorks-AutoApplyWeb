"""FR-AGT-3 / FR-AGT-8: NUworks scrape loop over the intercepted /api/v2/jobs JSON.

Pure loop (`scrape`) plus a thin Playwright adapter (`playwright_fetch_page`). Only the
adapter touches a browser; it reads intercepted JSON, never page HTML, and never sends
`keywords` (that param writes the student's server-side search history).
"""

import random
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlparse

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from nuworks_agent.postings import new_postings
from nuworks_agent.scoring import score_job

FetchPage = Callable[[int], dict[str, Any]]


class SessionExpired(Exception):
    """NUworks session is gone (401/403 or a login/SSO redirect). FR-AGT-2 re-logs in."""


class TransientScrapeError(Exception):
    """Non-2xx jobs response or malformed body. Retry later; never a truncated "success"."""


@dataclass(frozen=True)
class ScoredPosting:
    model: Mapping[str, Any]
    score: int
    matched_terms: list[str]


@dataclass(frozen=True)
class ScrapeResult:
    postings: list[ScoredPosting]
    suspicious_empty: bool
    # False when the run hit max_pages before any stop rule or empty page: the caller
    # must not treat it as finished (older unseen postings were never fetched).
    complete: bool = True


HOST = "northeastern-csm.symplicity.com"
SEARCH_URL = f"https://{HOST}/students/app/jobs/search"
JOBS_API_PATH = "/api/v2/jobs"
# Path fragments that mean "bounced to a login/SSO page" even on the NUworks host.
LOGIN_MARKERS = ("login", "sso", "shibboleth")


def posted_date(model: Mapping[str, Any]) -> date:
    """Posted date: jobs_iso_times.job_start, else postdate ("Mon DD, YYYY")."""
    start = (model.get("jobs_iso_times") or {}).get("job_start")
    if start:
        return datetime.fromisoformat(start).date()
    return datetime.strptime(model["postdate"], "%b %d, %Y").date()


def scrape(
    fetch_page: FetchPage,
    *,
    seen: Mapping[str, date],
    profile_terms: list[str],
    posted_within_days: int,
    today: date,
    sleep: Callable[[float], None],
    rng: random.Random,
    max_pages: int,
    min_delay_s: float = 2.0,
    max_delay_s: float = 6.0,
) -> ScrapeResult:
    """`seen` maps job_id -> posted date of every job the agent already has."""
    window_start = today - timedelta(days=posted_within_days)
    # Stop line: first run = window edge; later runs = newest posted date already seen.
    # NUworks dates are day-granular and order within a day is not publish order, so we
    # never stop at the first seen job_id: we rescan the whole newest seen day (and only
    # stop once a page shows a strictly older posting). Seen ids are skipped by
    # new_postings, so the rescan is cheap.
    stop_before = max(max(seen.values()), window_start) if seen else window_start
    models: list[Mapping[str, Any]] = []
    suspicious = False
    complete = False
    for page_no in range(1, max_pages + 1):
        if page_no > 1:  # FR-AGT-8: randomized delay, sequential, never before page 1
            sleep(rng.uniform(min_delay_s, max_delay_s))
        data = fetch_page(page_no)
        page_models = data.get("models")
        if not isinstance(page_models, list):
            raise TransientScrapeError("jobs response has no models list")
        if not page_models:
            complete = True
            # NUworks fails silently on bad params: total 0 + empty currentSort on page 1.
            suspicious = (
                page_no == 1
                and data.get("total") == 0
                and (data.get("metadata") or {}).get("currentSort") == []
            )
            break
        models.extend(page_models)
        if any(posted_date(m) < stop_before for m in page_models):
            complete = True
            break
    in_window = [m for m in models if posted_date(m) >= window_start]
    postings = [
        ScoredPosting(
            m,
            *score_job(
                profile_terms,
                title=m["job_title"],
                description_html=m["job_desc"],
                qualifications="",
            ),
        )
        for m in new_postings(in_window, set(seen))
    ]
    return ScrapeResult(postings, suspicious, complete)


def _is_login_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.hostname != HOST:
        return True  # off the NUworks host (Microsoft/Shibboleth SSO, etc.)
    return any(m in parsed.path.lower() for m in LOGIN_MARKERS)


def playwright_fetch_page(page: Any, *, per_page: int = 50) -> FetchPage:
    """Build `fetch_page` from one open Playwright page (one browser, one context)."""

    def is_jobs_call(response: Any) -> bool:
        return (
            response.request.method == "GET"
            and urlparse(response.url).path == JOBS_API_PATH
        )

    def fetch(page_no: int) -> dict[str, Any]:
        # No `keywords` param: it would write the student's server-side search history.
        url = f"{SEARCH_URL}?sort=!postdate&perPage={per_page}&page={page_no}"
        try:
            with page.expect_response(is_jobs_call) as info:
                page.goto(url)
        except PlaywrightTimeoutError:
            if _is_login_url(page.url):
                raise SessionExpired(page.url) from None
            raise
        if _is_login_url(page.url):
            raise SessionExpired("redirected to login")
        response = info.value
        if response.status in (401, 403):
            raise SessionExpired(f"jobs API returned {response.status}")
        if not 200 <= response.status < 300:
            raise TransientScrapeError(f"jobs API returned {response.status}")
        data: dict[str, Any] = response.json()
        return data

    return fetch
