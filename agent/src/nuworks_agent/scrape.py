"""FR-AGT-3 / FR-AGT-8: NUworks scrape loop over the intercepted /api/v2/jobs JSON.

Stub: types and signatures only, so the red tests fail on behaviour, not imports.
"""

import random
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any

FetchPage = Callable[[int], dict[str, Any]]


class SessionExpired(Exception):
    """NUworks session is gone (401/403 or a login/SSO redirect). FR-AGT-2 re-logs in."""


@dataclass(frozen=True)
class ScoredPosting:
    model: Mapping[str, Any]
    score: int
    matched_terms: list[str]


@dataclass(frozen=True)
class ScrapeResult:
    postings: list[ScoredPosting]
    suspicious_empty: bool


def posted_date(model: Mapping[str, Any]) -> date:
    """Posted date: jobs_iso_times.job_start, else postdate ("Mon DD, YYYY")."""
    raise NotImplementedError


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
    raise NotImplementedError


def playwright_fetch_page(page: Any, *, per_page: int = 50) -> FetchPage:
    raise NotImplementedError
