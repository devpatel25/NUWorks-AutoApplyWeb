"""FR-AGT-1/3/4/6/8: one `agent run` pass: config, scrape, score, upload, heartbeat.

State (seen job ids and the last scrape time) lives only on this laptop. The app is
told about a posting only after it is scored, and a failed upload leaves it unseen so
the next run retries it (the server dedupes by NUworks job id).
"""

import html
import json
import random
import re
import time
from collections.abc import Callable, Mapping
from contextlib import ExitStack
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, Protocol

from nuworks_agent import api, session
from nuworks_agent.scrape import (
    FetchPage,
    ScoredPosting,
    SessionExpired,
    TransientScrapeError,
    playwright_fetch_page,
    posted_date,
    scrape,
)

STATE_FILE = "state.json"
BATCH = 5  # JobsUploadRequest allows at most 5 jobs (4.5 MB body limit)
DETAIL_URL = f"https://{session.HOST}/students/app/jobs/detail/"
_TAG = re.compile(r"<[^>]+>")
_JOB_ID = re.compile(r"^[0-9a-f]{32}$")
_JITTER = 0.25
# The app allows 60 requests/min/device. One batch a second stays under it; if the
# limit still trips (other routes share the budget), wait and retry a few times.
UPLOAD_PACE_S = 1.0
UPLOAD_ATTEMPTS = 5
DEFAULT_RATE_WAIT_S = 30.0
MAX_RATE_WAIT_S = 90.0


class Client(Protocol):
    def config(self) -> dict[str, Any]: ...
    def upload_jobs(
        self, jobs: list[dict[str, Any]], *, silent: bool
    ) -> dict[str, Any]: ...
    def heartbeat(
        self, *, last_scrape_at: str | None, nuworks_session: str
    ) -> None: ...


@dataclass(frozen=True)
class RunResult:
    status: Literal["ok", "session_expired"]
    uploaded: int = 0
    complete: bool = True


def _plain(text: object, limit: int) -> str:
    """Job text is untrusted: strip tags, decode entities, then drop any "<" they made."""
    s = html.unescape(_TAG.sub(" ", str(text or "")))
    s = s.replace("<", "‹").replace("\0", "")
    return " ".join(s.split())[:limit]


def _iso(value: object) -> str | None:
    """An ISO datetime with an offset, as the contract needs; anything else is None."""
    try:
        d = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return d.isoformat() if d.tzinfo else None


def to_job(sp: ScoredPosting) -> dict[str, Any]:
    """Map one scored NUworks posting to the contract Job. Raises ValueError if unusable."""
    m = sp.model
    job_id = m["job_id"]
    if not _JOB_ID.fullmatch(job_id):
        raise ValueError("not a NUworks job id")
    times = m.get("jobs_iso_times") or {}
    postdate = _iso(times.get("job_start")) or f"{posted_date(m).isoformat()}T00:00:00Z"
    deadline = _iso(times.get("job_end"))
    if deadline is None and m.get("deadline"):
        try:
            end = datetime.strptime(str(m["deadline"]), "%b %d, %Y").date()
            deadline = f"{end.isoformat()}T23:59:00Z"
        except ValueError:
            pass
    return {
        "nuworks_job_id": job_id,
        "title": _plain(m["job_title"], 500) or "(untitled)",
        "employer": _plain(m.get("name"), 500),
        "location": _plain(m.get("job_location"), 500),
        "deadline": deadline,
        "postdate": postdate,
        "description": _plain(m.get("job_desc"), 50000),
        "url": f"{DETAIL_URL}{job_id}",
        "score": sp.score,
        "matched_terms": sp.matched_terms,
        # ponytail: demo is resume only; read the document types from the posting later.
        "required_docs": ["resume"],
        "manual_reason": None,
    }


def _excluded(m: Mapping[str, Any], search: Mapping[str, Any]) -> bool:
    companies = [c.casefold() for c in search.get("exclude_companies", []) if c.strip()]
    words = [w.casefold() for w in search.get("exclude_keywords", []) if w.strip()]
    employer = str(m.get("name") or "").casefold()
    text = _plain(f"{m.get('job_title')} {m.get('job_desc')}", 10**6).casefold()
    return any(c in employer for c in companies) or any(w in text for w in words)


def _load_state() -> tuple[dict[str, date], str | None, bool]:
    """seen ids, last scrape time, and whether a first COMPLETE scrape has happened."""
    try:
        raw = json.loads((session.config_dir() / STATE_FILE).read_text())
        seen = {k: date.fromisoformat(v) for k, v in raw["seen"].items()}
        # State from before this flag existed: a non-empty `seen` means it was done.
        return seen, raw.get("last_scrape_at"), bool(raw.get("first_scrape_done", seen))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}, None, False


def last_scrape_at() -> str | None:
    return _load_state()[1]


def _save_state(
    seen: Mapping[str, date], last_scrape_at: str | None, first_scrape_done: bool
) -> None:
    session.write_private_json(
        STATE_FILE,
        {
            "seen": {k: v.isoformat() for k, v in seen.items()},
            "last_scrape_at": last_scrape_at,
            "first_scrape_done": first_scrape_done,
        },
    )


def _upload_batch(
    client: Client,
    batch: list[dict[str, Any]],
    silent: bool,
    sleep: Callable[[float], None],
) -> None:
    """Upload one batch, waiting out 429s. Any other error (401 included) propagates."""
    for attempt in range(UPLOAD_ATTEMPTS):
        try:
            client.upload_jobs(batch, silent=silent)
            return
        except api.RateLimited as e:
            if attempt == UPLOAD_ATTEMPTS - 1:
                raise
            wait = DEFAULT_RATE_WAIT_S if e.retry_after is None else e.retry_after
            sleep(min(wait, MAX_RATE_WAIT_S))


def next_delay_s(cfg: Mapping[str, Any], rng: random.Random) -> float:
    """FR-AGT-8: the configured interval plus up to 25% random jitter."""
    base = cfg["search_config"]["check_interval_min"] * 60
    return float(base * rng.uniform(1, 1 + _JITTER))


def run_once(
    client: Client,
    *,
    fetch_page: FetchPage,
    check_session: Callable[[], str],
    now: datetime,
    sleep: Callable[[float], None],
    rng: random.Random,
    max_pages: int = 20,
) -> RunResult:
    cfg = client.config()
    search = cfg["search_config"]
    seen, last_scrape_at, first_done = _load_state()
    try:
        expired = check_session() == "expired"
    except RuntimeError:  # the probe got an unexpected status (a 502 from NUworks, say)
        raise TransientScrapeError("NUworks session check failed") from None
    if expired:
        session.record_nuworks_state("expired")
        client.heartbeat(last_scrape_at=last_scrape_at, nuworks_session="expired")
        return RunResult("session_expired")
    skills = cfg["profile"].get("skills", [])
    try:
        res = scrape(
            fetch_page,
            seen=seen,
            profile_terms=[s for s in skills if isinstance(s, str)],
            posted_within_days=search["posted_within_days"],
            today=now.date(),
            sleep=sleep,
            rng=rng,
            max_pages=max_pages,
        )
    except SessionExpired:
        session.record_nuworks_state("expired")
        client.heartbeat(last_scrape_at=last_scrape_at, nuworks_session="expired")
        return RunResult("session_expired")
    jobs = []
    for sp in res.postings:
        if _excluded(sp.model, search):
            continue
        try:
            jobs.append(to_job(sp))
        except ValueError:
            continue  # one bad posting must not 400 every batch forever
    silent = not first_done  # the first complete scrape fills the feed without a push
    for i in range(0, len(jobs), BATCH):
        if i:
            sleep(UPLOAD_PACE_S)
        _upload_batch(client, jobs[i : i + BATCH], silent, sleep)
    stamp = now.isoformat()
    if res.complete:
        for sp in res.postings:
            seen[sp.model["job_id"]] = posted_date(sp.model)
    # An incomplete run never advances `seen`: older unseen postings were not fetched.
    _save_state(seen, stamp, first_done or res.complete)
    session.record_nuworks_state("ok")
    client.heartbeat(last_scrape_at=stamp, nuworks_session="ok")
    return RunResult("ok", len(jobs), res.complete)


def _one_pass(client: Client, rng: random.Random) -> RunResult:
    with ExitStack() as stack:
        fetcher: list[FetchPage] = []

        def fetch(page_no: int) -> dict[str, Any]:
            if not fetcher:  # open the browser only if the session probe passed
                page = stack.enter_context(session.saved_page())
                fetcher.append(playwright_fetch_page(page))
            return fetcher[0](page_no)

        return run_once(
            client,
            fetch_page=fetch,
            check_session=session.check_session,
            now=datetime.now().astimezone(),
            sleep=time.sleep,
            rng=rng,
        )


def run_session(client: Client, *, once: bool) -> RunResult:
    """`agent run`: repeat a pass every configured interval until interrupted."""
    rng = random.Random()
    while True:
        try:
            result = _one_pass(client, rng)
        except api.Unauthorized:
            raise  # revoked token: the student must pair again
        except (api.ApiError, TransientScrapeError):
            if once:
                raise
            # A network blip or a 5xx must not end a long-running agent: try next interval.
            print(
                "Check failed (the app or NUworks did not answer); retrying.",
                flush=True,
            )
            time.sleep(_retry_delay_s(client, rng))
            continue
        if once:
            return result
        print(summary(result), flush=True)
        time.sleep(_retry_delay_s(client, rng))


def _retry_delay_s(client: Client, rng: random.Random) -> float:
    """The next interval; config() may fail right after a good pass, so never let it end the loop."""
    try:
        return next_delay_s(client.config(), rng)
    except api.ApiError:
        return 300.0  # the app is down too: wait five minutes


def summary(r: RunResult) -> str:
    if r.status == "session_expired":
        return "NUworks session expired. Run `agent login`; the next check continues."
    tail = "" if r.complete else " (more pages remain; will continue next run)"
    return f"Checked NUworks: {r.uploaded} new matches uploaded{tail}."
