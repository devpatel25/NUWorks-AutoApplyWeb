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
from nuworks_agent.session import (
    SessionExpired,
)  # one definition, defined in session.py

FetchPage = Callable[[int], dict[str, Any]]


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
# Every logged-in page lives under APP_PREFIX. Any other page on the host (the
# "Students: Sign-in method" page, whose exact URL was never recorded) or any path
# with a login marker means the session bounced to sign-in.
APP_PREFIX = "/students/app/"
LOGIN_MARKERS = ("login", "sso", "shibboleth")
NEWEST_FIRST = {"postdate": "desc"}


def posted_date(model: Mapping[str, Any]) -> date:
    """Posted date: jobs_iso_times.job_start, else postdate ("Mon DD, YYYY")."""
    try:
        start = (model.get("jobs_iso_times") or {}).get("job_start")
        if start:
            return datetime.fromisoformat(start).date()
        return datetime.strptime(model["postdate"], "%b %d, %Y").date()
    except (KeyError, TypeError, ValueError, AttributeError) as e:
        raise TransientScrapeError("posting has no readable posted date") from e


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
        # Both stop rules assume newest first. NUworks silently falls back to
        # job_title asc on a bad sort, which would end the run early and look complete.
        if (data.get("metadata") or {}).get("currentSort") != NEWEST_FIRST:
            raise TransientScrapeError("jobs page is not sorted newest first")
        models.extend(page_models)
        if any(posted_date(m) < stop_before for m in page_models):
            complete = True
            break
    in_window = [_checked(m) for m in models if posted_date(m) >= window_start]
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


def _checked(model: Mapping[str, Any]) -> Mapping[str, Any]:
    """The hand-off reads job_id, job_title and job_desc: a bad shape is Transient, not a crash."""
    for key in ("job_id", "job_title"):
        value = model.get(key)
        if not isinstance(value, str) or not value:
            raise TransientScrapeError(f"posting has no usable {key}")
    desc = model.get("job_desc")
    if desc is None:
        return {**model, "job_desc": ""}
    if not isinstance(desc, str):
        raise TransientScrapeError("posting job_desc is not text")
    return model


def _is_login_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.hostname != HOST:
        return True  # off the NUworks host (Microsoft/Shibboleth SSO, etc.)
    path = parsed.path.lower()
    return not path.startswith(APP_PREFIX) or any(m in path for m in LOGIN_MARKERS)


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
                raise SessionExpired("redirected to login") from None
            raise TransientScrapeError("no jobs response before timeout") from None
        if _is_login_url(page.url):
            raise SessionExpired("redirected to login")
        response = info.value
        if response.status in (401, 403):
            raise SessionExpired(f"jobs API returned {response.status}")
        if not 200 <= response.status < 300:
            raise TransientScrapeError(f"jobs API returned {response.status}")
        try:
            data = response.json()
        except ValueError as e:  # JSONDecodeError: HTML error page with a 2xx
            raise TransientScrapeError("jobs response is not JSON") from e
        if not isinstance(data, dict):
            raise TransientScrapeError("jobs response is not a JSON object")
        return data

    return fetch
