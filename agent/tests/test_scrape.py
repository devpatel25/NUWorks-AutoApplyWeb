"""FR-AGT-3 scrape loop + stop rules, FR-AGT-8 politeness.

Driven by synthetic /api/v2/jobs fixtures (tests/fixtures/README.md) and fakes.
No test touches the network or launches a browser.
"""

import json
import random
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any, ClassVar
from urllib.parse import parse_qs, urlparse

import pytest
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from nuworks_agent.scoring import score_job
from nuworks_agent.scrape import (
    ScrapeResult,
    SessionExpired,
    TransientScrapeError,
    playwright_fetch_page,
    posted_date,
    scrape,
)

FIXTURES = Path(__file__).parent / "fixtures"
TODAY = date(2026, 12, 12)
TERMS = ["Python", "SQL", "React", "Kubernetes"]


def load(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((FIXTURES / name).read_text())
    return data


def jid(n: int) -> str:
    return f"{n:032x}"


PAGES = {k: load(f"jobs_page_{k}.json") for k in (1, 2, 3)}
PAST_END = load("jobs_past_end.json")
SUSPICIOUS = load("jobs_suspicious_empty.json")


class Recorder:
    """fetch_page + sleep fakes sharing one event log."""

    def __init__(self, pages: Mapping[int, dict[str, Any]], default: dict[str, Any]):
        self.pages = pages
        self.default = default
        self.events: list[tuple[str, Any]] = []

    def fetch(self, page: int) -> dict[str, Any]:
        self.events.append(("fetch", page))
        return self.pages.get(page, self.default)

    def sleep(self, seconds: float) -> None:
        self.events.append(("sleep", seconds))

    @property
    def fetched(self) -> list[int]:
        return [v for k, v in self.events if k == "fetch"]

    @property
    def slept(self) -> list[float]:
        return [v for k, v in self.events if k == "sleep"]


def run(
    rec: Recorder,
    *,
    seen: Mapping[str, date] | None = None,
    window: int = 30,
    max_pages: int = 20,
    rng: random.Random | None = None,
    **kw: Any,
) -> ScrapeResult:
    return scrape(
        rec.fetch,
        seen=seen or {},
        profile_terms=TERMS,
        posted_within_days=window,
        today=TODAY,
        sleep=rec.sleep,
        rng=rng or random.Random(0),
        max_pages=max_pages,
        **kw,
    )


def ids(result: ScrapeResult) -> list[str]:
    return [p.model["job_id"] for p in result.postings]


# --- posted date -----------------------------------------------------------


def test_fr_agt_3_posted_date_uses_iso_job_start() -> None:
    model = PAGES[1]["models"][0]
    model = {**model, "postdate": "garbage"}  # ISO wins over postdate
    assert posted_date(model) == date(2026, 12, 11)


def test_fr_agt_3_posted_date_falls_back_to_postdate() -> None:
    assert posted_date({"job_id": jid(1), "postdate": "Dec 03, 2026"}) == date(
        2026, 12, 3
    )


# --- AC1 first run: window stop rule -----------------------------------------


def test_fr_agt_3_first_run_stops_after_page_with_posting_older_than_window() -> None:
    rec = Recorder(PAGES, PAST_END)
    result = run(rec, window=7)  # cutoff Dec 5; page 2 holds a Dec 3 posting
    assert rec.fetched == [1, 2]  # page 3 never requested
    assert jid(9) not in ids(result)  # the Dec 3 posting is out of window
    assert ids(result) == [jid(n) for n in (1, 3, 4, 5, 6, 7, 8)]


def test_fr_agt_3_first_run_30_day_window_stops_on_page_3() -> None:
    rec = Recorder(PAGES, PAST_END)
    result = run(rec, window=30)  # cutoff Nov 12; page 3 holds Nov 10
    assert rec.fetched == [1, 2, 3]
    assert ids(result) == [jid(n) for n in (1, 3, 4, 5, 6, 7, 8, 9, 10, 11)]


# --- AC2 later run: newest-seen-day stop rule ---------------------------------


def test_fr_agt_3_later_run_stops_after_page_older_than_newest_seen_day() -> None:
    rec = Recorder(PAGES, PAST_END)
    seen = {jid(7): date(2026, 12, 8), jid(10): date(2026, 12, 1)}
    result = run(rec, seen=seen, window=60)
    assert rec.fetched == [1, 2]  # page 2 has a Dec 3 posting < Dec 8
    got = ids(result)
    assert jid(7) not in got and jid(10) not in got  # seen ids skipped
    assert jid(8) in got  # same day as seen job 7, listed after it: still new
    for n in (1, 3, 4, 5, 6):
        assert jid(n) in got


def test_fr_agt_3_later_run_does_not_stop_at_first_seen_id() -> None:
    # Newest seen job is first on page 1; same-day postings after it still count.
    rec = Recorder(PAGES, PAST_END)
    result = run(rec, seen={jid(1): date(2026, 12, 11)}, window=60)
    assert rec.fetched == [1]  # page 1 already holds a Dec 10 posting < Dec 11
    assert ids(result) == [jid(3), jid(4), jid(5)]


# --- AC3 empty page and max_pages ----------------------------------------------


def test_fr_agt_3_empty_page_stops_the_loop() -> None:
    rec = Recorder(PAGES, PAST_END)
    result = run(rec, window=60)  # nothing older than Oct 13: walks to the end
    assert rec.fetched == [1, 2, 3, 4]
    assert ids(result) == [jid(n) for n in (1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13)]


def test_fr_agt_3_empty_first_page_returns_nothing() -> None:
    rec = Recorder({}, {**PAST_END, "page": 1})
    result = run(rec)
    assert rec.fetched == [1]
    assert result.postings == []
    assert result.suspicious_empty is False


def test_fr_agt_3_max_pages_caps_fetches() -> None:
    rec = Recorder({}, PAGES[1])  # every page is in-window and non-empty
    result = run(rec, window=60, max_pages=3)
    assert rec.fetched == [1, 2, 3]
    assert ids(result) == [jid(n) for n in (1, 3, 4, 5)]  # deduped across pages


# --- AC4 suspicious empty -----------------------------------------------------


def test_fr_agt_3_suspicious_empty_first_page_is_flagged() -> None:
    rec = Recorder({1: SUSPICIOUS}, PAST_END)
    result = run(rec)
    assert result.suspicious_empty is True
    assert result.postings == []
    assert rec.fetched == [1]


def test_fr_agt_3_normal_run_is_not_suspicious() -> None:
    assert run(Recorder(PAGES, PAST_END)).suspicious_empty is False


# --- AC5 hand-off to new_postings + score_job ----------------------------------


def test_fr_agt_3_hand_off_dedups_drops_not_qualified_keeps_applied() -> None:
    got = ids(run(Recorder(PAGES, PAST_END), window=60))
    assert got.count(jid(4)) == 1  # duplicate across pages 1 and 2
    assert jid(2) not in got  # Not Qualified
    assert jid(3) in got  # Applied is kept (new_postings semantics)


def test_fr_agt_3_hand_off_scores_each_posting_with_score_job() -> None:
    result = run(Recorder(PAGES, PAST_END), window=60)
    assert result.postings
    for p in result.postings:
        assert isinstance(p.score, int) and 0 <= p.score <= 100
        assert (p.score, p.matched_terms) == score_job(
            TERMS,
            title=p.model["job_title"],
            description_html=p.model["job_desc"],
            qualifications="",
        )
    first = result.postings[0]
    assert (first.score, first.matched_terms) == (50, ["Python", "SQL"])


@pytest.mark.parametrize(
    "change",
    [
        {"job_id": None},
        {"job_id": ["unhashable"]},
        {"job_title": 7},
        {"job_title": ""},
        {"job_desc": 5},
        {"remove": "job_id"},
        {"remove": "job_title"},
    ],
)
def test_fr_agt_3_malformed_posting_raises_transient_error(
    change: dict[str, Any],
) -> None:
    page = json.loads(json.dumps(PAGES[1]))
    model = page["models"][0]
    if "remove" in change:
        del model[change["remove"]]
    else:
        model.update(change)
    with pytest.raises(TransientScrapeError):
        run(Recorder({1: page}, PAST_END), window=60)


def test_fr_agt_3_null_description_is_treated_as_empty() -> None:
    page = json.loads(json.dumps(PAGES[1]))
    page["models"][0]["job_desc"] = None
    result = run(Recorder({1: page}, PAST_END), window=60)
    assert result.postings


# --- AC6 politeness (FR-AGT-8) -------------------------------------------------


def test_fr_agt_8_sleeps_once_between_fetches_never_before_first() -> None:
    rec = Recorder(PAGES, PAST_END)
    run(rec, window=60, rng=random.Random(42), min_delay_s=0.5, max_delay_s=1.5)
    assert [k for k, _ in rec.events] == [
        "fetch",
        "sleep",
        "fetch",
        "sleep",
        "fetch",
        "sleep",
        "fetch",
    ]
    assert all(0.5 <= s <= 1.5 for s in rec.slept)
    assert len(set(rec.slept)) > 1  # randomized, not a fixed delay


def test_fr_agt_8_default_delay_is_between_2_and_6_seconds() -> None:
    rec = Recorder(PAGES, PAST_END)
    run(rec, window=60, rng=random.Random(7))
    assert len(rec.slept) == 3
    assert all(2.0 <= s <= 6.0 for s in rec.slept)


def test_fr_agt_8_single_page_run_never_sleeps() -> None:
    rec = Recorder({1: SUSPICIOUS}, PAST_END)
    run(rec)
    assert rec.slept == []


# --- AC7 Playwright adapter with a fake page -----------------------------------

SEARCH = "https://northeastern-csm.symplicity.com/students/app/jobs/search"
API = "https://northeastern-csm.symplicity.com/api/v2/jobs"


class FakeResponse:
    def __init__(
        self, url: str, body: Any = None, *, status: int = 200, method: str = "GET"
    ):
        self.url = url
        self.status = status
        self.request = SimpleNamespace(method=method)
        self._body = body

    def json(self) -> Any:
        return self._body


class FakePage:
    """Mimics the sync Playwright Page bits the adapter may use. No browser."""

    def __init__(self, responses: list[FakeResponse], final_url: str | None = None):
        self.responses = responses
        self.final_url = final_url
        self.url = "about:blank"
        self.gotos: list[str] = []

    @contextmanager
    def expect_response(
        self, predicate: Callable[[Any], bool], **_: Any
    ) -> Iterator[SimpleNamespace]:
        info = SimpleNamespace()
        yield info
        matches = [r for r in self.responses if predicate(r)]
        if not matches:
            raise PlaywrightTimeoutError("no matching response")
        info.value = matches[0]

    def goto(self, url: str, **_: Any) -> None:
        self.gotos.append(url)
        self.url = self.final_url or url

    def content(self) -> str:
        raise AssertionError("adapter must not read page HTML")

    def inner_html(self, *_: Any, **__: Any) -> str:
        raise AssertionError("adapter must not read page HTML")


def query(url: str) -> dict[str, list[str]]:
    return parse_qs(urlparse(url).query)


def test_fr_agt_3_adapter_navigates_search_sorted_newest_first() -> None:
    page = FakePage([FakeResponse(f"{API}?page=3", PAGES[3])])
    playwright_fetch_page(page)(3)
    (url,) = page.gotos
    assert url.startswith(SEARCH)
    q = query(url)
    assert q["sort"] == ["!postdate"]
    assert q["page"] == ["3"]
    assert q["perPage"] == ["50"]
    assert "keywords" not in q and "keywords" not in url


def test_fr_agt_3_adapter_honours_per_page() -> None:
    page = FakePage([FakeResponse(f"{API}?page=1", PAGES[1])])
    playwright_fetch_page(page, per_page=20)(1)
    assert query(page.gotos[0])["perPage"] == ["20"]


def test_fr_agt_3_adapter_returns_intercepted_jobs_json() -> None:
    page = FakePage(
        [
            FakeResponse(f"{API}/filters/students", {"wrong": "filters"}),
            FakeResponse(f"{API}?page=2", {"wrong": "post"}, method="POST"),
            FakeResponse(f"{API}?json_mode=read_only&page=2&perPage=50", PAGES[2]),
        ]
    )
    assert playwright_fetch_page(page)(2) == PAGES[2]


def test_fr_agt_3_adapter_fetches_pages_sequentially_on_one_page() -> None:
    page = FakePage([FakeResponse(f"{API}?page=1", PAGES[1])])
    fetch = playwright_fetch_page(page)
    fetch(1)
    fetch(2)
    assert [query(u)["page"] for u in page.gotos] == [["1"], ["2"]]


@pytest.mark.parametrize("status", [401, 403])
def test_fr_agt_3_adapter_raises_session_expired_on_auth_status(status: int) -> None:
    page = FakePage([FakeResponse(f"{API}?page=1", {"error": "x"}, status=status)])
    with pytest.raises(SessionExpired):
        playwright_fetch_page(page)(1)


@pytest.mark.parametrize(
    "login_url",
    [
        "https://login.microsoftonline.com/common/oauth2/authorize?client_id=x",
        "https://northeastern-csm.symplicity.com/login",
    ],
)
@pytest.mark.parametrize("jobs_call_fired", [True, False])
def test_fr_agt_3_adapter_raises_session_expired_on_login_redirect(
    login_url: str, jobs_call_fired: bool
) -> None:
    responses = [FakeResponse(f"{API}?page=1", PAGES[1])] if jobs_call_fired else []
    page = FakePage(responses, final_url=login_url)
    with pytest.raises(SessionExpired):
        playwright_fetch_page(page)(1)


# --- review fixes: errors and truncation must not look like success -------------


@pytest.mark.parametrize("status", [429, 500, 502])
def test_fr_agt_3_adapter_raises_transient_error_on_other_non_2xx(status: int) -> None:
    page = FakePage([FakeResponse(f"{API}?page=1", {"error": "boom"}, status=status)])
    with pytest.raises(TransientScrapeError):
        playwright_fetch_page(page)(1)


@pytest.mark.parametrize("body", [{"error": "Internal Server Error"}, {"models": None}])
def test_fr_agt_3_malformed_page_raises_instead_of_stopping_quietly(
    body: dict[str, Any],
) -> None:
    rec = Recorder({1: PAGES[1], 2: body}, PAST_END)
    with pytest.raises(TransientScrapeError):
        run(rec, seen={jid(99): date(2026, 11, 1)}, window=60)


def test_fr_agt_3_max_pages_cap_marks_run_incomplete() -> None:
    rec = Recorder({}, PAGES[1])
    assert run(rec, window=60, max_pages=3).complete is False


def test_fr_agt_3_stop_rule_and_empty_page_mark_run_complete() -> None:
    assert run(Recorder(PAGES, PAST_END), window=7).complete is True
    assert run(Recorder(PAGES, PAST_END), window=60).complete is True


def test_fr_agt_3_later_run_never_walks_past_the_window() -> None:
    # Newest seen day (Oct 1) is older than the 7-day window: stop at the window edge.
    rec = Recorder(PAGES, PAST_END)
    run(rec, seen={jid(99): date(2026, 10, 1)}, window=7)
    assert rec.fetched == [1, 2]


def test_fr_agt_3_null_metadata_is_not_a_crash() -> None:
    rec = Recorder({1: {"total": 0, "models": [], "metadata": None}}, PAST_END)
    assert run(rec).suspicious_empty is False


# --- review round 2: stop-rule proof, sort check, on-host sign-in bounce ---------


def with_date(model: Mapping[str, Any], day: date, n: int) -> dict[str, Any]:
    """Copy of a fixture model with a new job_id and posted date."""
    iso = f"{day.isoformat()}T00:00:00-05:00"
    return {
        **model,
        "job_id": jid(n),
        "postdate": day.strftime("%b %d, %Y"),
        "jobs_iso_times": {"job_start": iso, "job_end": iso},
    }


def page_of(page_no: int, *models: dict[str, Any]) -> dict[str, Any]:
    return {**PAGES[1], "page": page_no, "models": list(models)}


def test_fr_agt_3_later_run_fetches_next_page_after_seen_job_ends_a_page() -> None:
    # Seen job is the last item on page 1; an unseen posting from the same day is
    # first on page 2. A "stop at the first seen job_id" rule would never fetch page 2.
    base = PAGES[1]["models"][0]
    dec10, dec3 = date(2026, 12, 10), date(2026, 12, 3)
    pages = {
        1: page_of(
            1, with_date(base, date(2026, 12, 11), 21), with_date(base, dec10, 22)
        ),
        2: page_of(2, with_date(base, dec10, 23), with_date(base, dec3, 24)),
    }
    rec = Recorder(pages, PAST_END)
    result = run(rec, seen={jid(22): dec10}, window=60)
    assert rec.fetched == [1, 2]
    assert jid(23) in ids(result) and jid(22) not in ids(result)


@pytest.mark.parametrize("current_sort", [{"job_title": "asc"}, [], None])
def test_fr_agt_3_non_empty_page_not_sorted_newest_first_raises(
    current_sort: Any,
) -> None:
    # NUworks silently falls back to job_title asc on a bad sort; the stop rules would
    # then cut the run short and look complete. Treat it as an error, not a result.
    bad = {
        **PAGES[1],
        "metadata": {**PAGES[1]["metadata"], "currentSort": current_sort},
    }
    with pytest.raises(TransientScrapeError):
        run(Recorder({1: bad}, PAST_END), window=60)


def test_fr_agt_3_malformed_posted_date_raises_transient_error() -> None:
    bad_model = {**PAGES[1]["models"][0], "jobs_iso_times": {}, "postdate": "soon"}
    with pytest.raises(TransientScrapeError):
        run(Recorder({1: page_of(1, bad_model)}, PAST_END), window=60)


@pytest.mark.parametrize(
    "signin_url",
    [
        "https://northeastern-csm.symplicity.com/students/?signin_tab=0",
        "https://northeastern-csm.symplicity.com/students/index.php?s=home",
        "https://northeastern-csm.symplicity.com/",
    ],
)
@pytest.mark.parametrize("jobs_call_fired", [True, False])
def test_fr_agt_3_adapter_treats_on_host_page_outside_app_as_sign_in(
    signin_url: str, jobs_call_fired: bool
) -> None:
    responses = [FakeResponse(f"{API}?page=1", PAGES[1])] if jobs_call_fired else []
    page = FakePage(responses, final_url=signin_url)
    with pytest.raises(SessionExpired):
        playwright_fetch_page(page)(1)


def test_fr_agt_3_adapter_timeout_on_search_page_is_transient() -> None:
    with pytest.raises(TransientScrapeError):
        playwright_fetch_page(FakePage([]))(1)


@pytest.mark.parametrize("body", [["not", "an", "object"], "<html>"])
def test_fr_agt_3_adapter_non_object_json_is_transient(body: Any) -> None:
    page = FakePage([FakeResponse(f"{API}?page=1", body)])
    with pytest.raises(TransientScrapeError):
        playwright_fetch_page(page)(1)


class BadJsonResponse(FakeResponse):
    def json(self) -> Any:
        raise json.JSONDecodeError("Expecting value", "<html>", 0)


def test_fr_agt_3_adapter_undecodable_body_is_transient() -> None:
    page = FakePage([BadJsonResponse(f"{API}?page=1")])
    with pytest.raises(TransientScrapeError):
        playwright_fetch_page(page)(1)


# --- mutation testing: kill survivors of the stop-rule mutants (FR-AGT-3) --------


def test_fr_agt_3_posting_on_window_start_day_is_kept() -> None:
    # Boundary: window_start = today - N days is inside the window (>=, not >).
    base = PAGES[1]["models"][0]
    edge = date(2026, 12, 5)  # TODAY - 7 days
    page = page_of(1, with_date(base, edge, 31), with_date(base, date(2026, 12, 4), 32))
    result = run(Recorder({1: page}, PAST_END), window=7)
    assert jid(31) in ids(result)
    assert jid(32) not in ids(result)


def test_fr_agt_3_default_delay_bounds_are_2_and_6() -> None:
    class SpyRng(random.Random):
        calls: ClassVar[list[tuple[float, float]]] = []

        def uniform(self, a: float, b: float) -> float:
            self.calls.append((a, b))
            return a

    rng = SpyRng(0)
    run(Recorder(PAGES, PAST_END), window=60, rng=rng)
    assert rng.calls == [(2.0, 6.0)] * 3


def test_fr_agt_3_scoring_ignores_qualifications_text() -> None:
    # scrape() passes no qualifications; a term only in qualifications must not match.
    base = PAGES[1]["models"][0]
    model = {
        **with_date(base, date(2026, 12, 11), 33),
        "job_title": "t",
        "job_desc": "d",
    }
    result = scrape(
        Recorder({1: page_of(1, model)}, PAST_END).fetch,
        seen={},
        profile_terms=["xxxx"],
        posted_within_days=30,
        today=TODAY,
        sleep=lambda _s: None,
        rng=random.Random(0),
        max_pages=5,
    )
    assert [(p.score, p.matched_terms) for p in result.postings] == [(0, [])]


def test_fr_agt_3_missing_models_error_message() -> None:
    rec = Recorder({1: {"total": 1, "models": None}}, PAST_END)
    with pytest.raises(
        TransientScrapeError, match=r"^jobs response has no models list$"
    ):
        run(rec)


def test_fr_agt_3_unsorted_page_error_message() -> None:
    bad = {**PAGES[1], "metadata": {**PAGES[1]["metadata"], "currentSort": []}}
    with pytest.raises(
        TransientScrapeError, match=r"^jobs page is not sorted newest first$"
    ):
        run(Recorder({1: bad}, PAST_END))


def test_fr_agt_3_unreadable_date_error_message() -> None:
    with pytest.raises(
        TransientScrapeError, match=r"^posting has no readable posted date$"
    ):
        posted_date({"job_id": jid(1), "postdate": "soon"})
