"""FR-AGT-1 / FR-AGT-3 / FR-AGT-4 / FR-AGT-6 / FR-AGT-8: one `agent run` pass.

Fakes for the API client, the session check and the jobs pages. No network, no browser.
"""

import json
import random
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from nuworks_agent import api, runner, session
from nuworks_agent.scrape import ScoredPosting, TransientScrapeError
from nuworks_agent.session import SessionExpired

SCHEMAS = Path(__file__).parents[2] / "packages/contract/generated/agent-v1"
NOW = datetime(2026, 12, 13, 15, 0, tzinfo=UTC)


def validate_jobs(jobs: list[dict[str, Any]], silent: bool = False) -> None:
    schema = json.loads((SCHEMAS / "JobsUploadRequest.json").read_text())
    Draft202012Validator(schema).validate({"jobs": jobs, "silent": silent})


def jid(n: int) -> str:
    return f"{n:032x}"


def model(n: int, day: str = "2026-12-11", **over: Any) -> dict[str, Any]:
    d = date.fromisoformat(day)
    m: dict[str, Any] = {
        "job_id": jid(n),
        "job_title": f"Co-op {n}",
        "name": "Acme Widgets",
        "job_desc": "<p>Build <b>Python</b> services.</p>",
        "job_location": "Boston, MA",
        "postdate": d.strftime("%b %d, %Y").replace(" 0", " "),
        "deadline": "Jan 10, 2027",
        "qualified": "",
        "jobs_iso_times": {
            "job_start": f"{day}T00:00:00-05:00",
            "job_end": "2027-01-10T23:59:00-05:00",
        },
    }
    m.update(over)
    return m


def pages(models: list[dict[str, Any]], per: int = 50) -> Any:
    def fetch(page_no: int) -> dict[str, Any]:
        chunk = models[(page_no - 1) * per : page_no * per]
        return {
            "models": chunk,
            "total": len(models),
            "metadata": {"currentSort": {"postdate": "desc"}},
        }

    return fetch


class FakeClient:
    def __init__(self, skills: list[str] | None = None, **search: Any) -> None:
        self.cfg = {
            "search_config": {
                "posted_within_days": 30,
                "exclude_keywords": [],
                "exclude_companies": [],
                "check_interval_min": 30,
                **search,
            },
            "profile": {"skills": skills if skills is not None else ["Python", "SQL"]},
        }
        self.uploads: list[tuple[list[dict[str, Any]], bool]] = []
        self.beats: list[tuple[str | None, str]] = []
        self.fail_upload_on: int | None = None
        self.fail_with: Exception | None = None  # raised by every upload when set
        # one 429 (its retry_after) per upload attempt, popped in order
        self.limits: list[float | None] = []
        self.attempts = 0
        self.events: list[object] = []  # "upload" and slept seconds, in order

    def config(self) -> dict[str, Any]:
        return self.cfg

    def upload_jobs(
        self, jobs: list[dict[str, Any]], *, silent: bool
    ) -> dict[str, Any]:
        self.attempts += 1
        self.events.append("attempt")
        if self.limits:
            raise api.RateLimited(self.limits.pop(0))
        if self.fail_with is not None:
            raise self.fail_with
        if self.fail_upload_on == len(self.uploads):
            raise api.ApiError("500")
        self.uploads.append((jobs, silent))
        return {"created": [], "duplicates": []}

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self.beats.append((last_scrape_at, nuworks_session))


@pytest.fixture(autouse=True)
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path / "home"))
    return tmp_path / "home"


def go(client: FakeClient, models: list[dict[str, Any]], **kw: Any) -> runner.RunResult:
    args: dict[str, Any] = {
        "fetch_page": pages(models),
        "check_session": lambda: "ok",
        "now": NOW,
        "sleep": lambda s: None,
        "rng": random.Random(1),
        "max_pages": 20,
    }
    args.update(kw)
    return runner.run_once(client, **args)


def uploaded(c: FakeClient) -> list[dict[str, Any]]:
    return [j for batch, _ in c.uploads for j in batch]


def test_to_job_matches_contract_and_strips_html() -> None:
    sp = ScoredPosting(model(1), 50, ["Python"])
    job = runner.to_job(sp)
    validate_jobs([job])
    assert job["nuworks_job_id"] == jid(1)
    assert job["employer"] == "Acme Widgets"
    assert job["description"] == "Build Python services."
    assert job["url"].endswith(f"/students/app/jobs/detail/{jid(1)}")
    assert (job["score"], job["matched_terms"]) == (50, ["Python"])
    assert job["required_docs"] == ["resume"]
    assert job["postdate"] == "2026-12-11T00:00:00-05:00"
    assert job["deadline"] == "2027-01-10T23:59:00-05:00"


def test_to_job_escaped_markup_cannot_become_a_tag() -> None:
    m = model(
        1,
        job_desc="&lt;script&gt;alert(1)&lt;/script&gt; ok",
        job_title="A &lt;b&gt; B",
    )
    job = runner.to_job(ScoredPosting(m, 0, []))
    validate_jobs([job])
    assert "<" not in job["description"] and "<" not in job["title"]


def test_to_job_missing_deadline_and_iso_times_and_long_text() -> None:
    m = model(
        1, deadline=None, jobs_iso_times=None, job_desc="x" * 60000, job_location=None
    )
    job = runner.to_job(ScoredPosting(m, 0, []))
    validate_jobs([job])
    assert job["deadline"] is None
    assert job["location"] == ""
    assert len(job["description"]) == 50000
    assert job["postdate"].startswith("2026-12-11")


def test_first_run_uploads_silent_in_batches_of_five_then_heartbeats() -> None:
    c = FakeClient()
    models = [model(n) for n in range(1, 8)]
    res = go(c, models)
    assert [len(b) for b, _ in c.uploads] == [5, 2]
    assert all(silent for _, silent in c.uploads)
    for batch, silent in c.uploads:
        validate_jobs(batch, silent)
    assert res.uploaded == 7 and res.status == "ok"
    assert c.beats == [(NOW.isoformat(), "ok")]


def test_second_run_is_not_silent_and_only_uploads_new_postings() -> None:
    c = FakeClient()
    go(c, [model(n) for n in range(1, 4)])
    c.uploads.clear()
    go(c, [model(9, "2026-12-12")] + [model(n) for n in range(1, 4)])
    assert [j["nuworks_job_id"] for j in uploaded(c)] == [jid(9)]
    assert [s for _, s in c.uploads] == [False]


def test_scores_by_profile_skills() -> None:
    c = FakeClient(skills=["Python", "Rust"])
    go(c, [model(1)])
    j = uploaded(c)[0]
    assert (j["score"], j["matched_terms"]) == (50, ["Python"])


def test_excluded_company_and_keyword_are_not_uploaded_but_are_not_rescanned() -> None:
    c = FakeClient(exclude_companies=["acme widgets"], exclude_keywords=["unpaid"])
    models = [
        model(1),
        model(2, name="Other Co", job_desc="<p>Unpaid role</p>"),
        model(3, name="Other Co"),
    ]
    go(c, models)
    assert [j["nuworks_job_id"] for j in uploaded(c)] == [jid(3)]
    c.uploads.clear()
    go(c, models)
    assert uploaded(c) == []


def test_expired_session_skips_scrape_and_reports_expired() -> None:
    c = FakeClient()

    def boom(n: int) -> dict[str, Any]:
        raise AssertionError("must not scrape")

    res = go(c, [], check_session=lambda: "expired", fetch_page=boom)
    assert res.status == "session_expired" and c.uploads == []
    assert c.beats == [(None, "expired")]


def test_session_expiring_mid_scrape_reports_expired_and_saves_nothing() -> None:
    c = FakeClient()

    def dead(n: int) -> dict[str, Any]:
        raise SessionExpired("redirected to login")

    assert go(c, [], fetch_page=dead).status == "session_expired"
    assert c.beats[-1][1] == "expired" and c.uploads == []
    c2 = FakeClient()
    go(c2, [model(1)])
    assert [s for _, s in c2.uploads] == [
        True
    ]  # no seen state was written by the dead run


def test_failed_upload_keeps_postings_unseen_for_the_next_run() -> None:
    c = FakeClient()
    c.fail_upload_on = 1
    models = [model(n) for n in range(1, 8)]
    with pytest.raises(api.ApiError):
        go(c, models)
    c.fail_upload_on = None
    c.uploads.clear()
    go(c, models)
    assert len(uploaded(c)) == 7


def test_incomplete_scrape_uploads_but_does_not_advance_seen() -> None:
    c = FakeClient()
    models = [model(n) for n in range(1, 4)]
    res = go(c, models, fetch_page=pages(models, per=1), max_pages=2)
    assert res.complete is False and res.uploaded == 2
    c.uploads.clear()
    go(c, models)
    assert [s for _, s in c.uploads] == [True]  # still first run: seen never advanced


def test_unauthorized_propagates_and_saves_nothing() -> None:
    c = FakeClient()

    def revoked() -> dict[str, Any]:
        raise api.Unauthorized("revoked")

    c.config = revoked  # type: ignore[method-assign]
    with pytest.raises(api.Unauthorized):
        go(c, [model(1)])
    assert c.beats == []


def test_interval_is_configured_minutes_with_jitter() -> None:
    c = FakeClient(check_interval_min=30)
    delays = {runner.next_delay_s(c.cfg, random.Random(i)) for i in range(20)}
    assert all(1800 <= d <= 1800 * 1.25 for d in delays) and len(delays) > 1


def test_posting_with_an_id_the_contract_would_reject_is_skipped_not_fatal() -> None:
    c = FakeClient()
    bad = model(2, job_id="not-hex")
    res = go(c, [model(1), bad])
    assert [j["nuworks_job_id"] for j in uploaded(c)] == [jid(1)]
    assert res.uploaded == 1


def test_blank_title_gets_a_placeholder_so_the_batch_is_not_rejected() -> None:
    job = runner.to_job(ScoredPosting(model(1, job_title="<b> </b>"), 0, []))
    validate_jobs([job])


def test_blank_exclude_entries_exclude_nothing() -> None:
    c = FakeClient(exclude_companies=["", "  "], exclude_keywords=[" "])
    go(c, [model(1)])
    assert len(uploaded(c)) == 1


def test_an_empty_first_scrape_does_not_make_the_next_run_silent() -> None:
    c = FakeClient()
    go(c, [])  # complete first scrape that found nothing
    go(c, [model(1)])
    assert [s for _, s in c.uploads] == [False]


def test_an_incomplete_first_scrape_keeps_the_next_run_silent() -> None:
    c = FakeClient()
    models = [model(n) for n in range(1, 6)]
    go(c, models, fetch_page=pages(models, per=2), max_pages=1)  # 1 of 3 pages
    c.uploads.clear()
    go(c, models)
    assert all(silent for _, silent in c.uploads)


class _StopLoop(Exception):
    pass


def test_loop_survives_a_transient_error_but_not_a_revoked_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    outcomes: list[Any] = [api.ApiError("jobs failed (503)"), runner.RunResult("ok")]
    sleeps: list[float] = []

    def one_pass(client: Any, rng: Any) -> runner.RunResult:
        out = outcomes.pop(0)
        if isinstance(out, Exception):
            raise out
        return out

    def sleep(s: float) -> None:
        sleeps.append(s)
        if len(sleeps) == 2:
            raise _StopLoop

    monkeypatch.setattr(runner, "_one_pass", one_pass)
    monkeypatch.setattr(runner.time, "sleep", sleep)
    with pytest.raises(_StopLoop):
        runner.run_session(FakeClient(), once=False)
    assert len(sleeps) == 2  # slept after the failed pass AND after the good one

    monkeypatch.setattr(
        runner, "_one_pass", lambda *a: (_ for _ in ()).throw(api.Unauthorized("401"))
    )
    with pytest.raises(api.Unauthorized):
        runner.run_session(FakeClient(), once=False)


def test_loop_survives_config_failing_right_after_a_good_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FlakyConfig(FakeClient):
        calls = 0

        def config(self) -> dict[str, Any]:
            self.calls += 1
            if self.calls == 1:
                raise api.ApiError("config failed (503)")
            return super().config()

    sleeps: list[float] = []

    def sleep(s: float) -> None:
        sleeps.append(s)
        if len(sleeps) == 2:
            raise _StopLoop

    monkeypatch.setattr(runner, "_one_pass", lambda *a: runner.RunResult("ok"))
    monkeypatch.setattr(runner.time, "sleep", sleep)
    with pytest.raises(_StopLoop):
        runner.run_session(FlakyConfig(), once=False)
    assert len(sleeps) == 2  # the failed config() cost one retry sleep, not the loop


def test_a_failing_session_probe_is_transient_not_fatal() -> None:
    def probe() -> str:
        raise RuntimeError("NUworks session probe returned 503")

    with pytest.raises(TransientScrapeError):
        go(FakeClient(), [model(1)], check_session=probe)


# --- FR-AGT-3 / FR-AGT-8 / #110: stay under the 60 requests/min device limit ----------


def run_paced(c: FakeClient, models: list[dict[str, Any]]) -> None:
    go(c, models, sleep=c.events.append)


def after_first_upload(c: FakeClient) -> list[object]:
    """Everything the run did from its first upload request on (scrape sleeps excluded)."""
    return c.events[c.events.index("attempt") :]


def test_upload_batches_are_paced_so_a_big_first_scrape_stays_under_the_limit() -> None:
    c = FakeClient()
    run_paced(c, [model(n) for n in range(1, 12)])  # 11 jobs -> 3 batches
    assert after_first_upload(c) == [
        "attempt",
        runner.UPLOAD_PACE_S,
        "attempt",
        runner.UPLOAD_PACE_S,
        "attempt",
    ]
    assert runner.UPLOAD_PACE_S >= 1.0


def test_429_waits_retry_after_then_completes_and_advances_seen() -> None:
    c = FakeClient()
    c.limits = [7.0]
    models = [model(n) for n in range(1, 8)]
    run_paced(c, models)
    assert len(uploaded(c)) == 7
    assert after_first_upload(c)[:3] == ["attempt", 7.0, "attempt"]
    c.uploads.clear()
    go(c, models)
    assert uploaded(c) == []  # complete scrape: nothing is resent


def test_429_without_retry_after_still_waits_before_retrying() -> None:
    c = FakeClient()
    c.limits = [None]
    run_paced(c, [model(1)])
    waits = [e for e in after_first_upload(c) if isinstance(e, float)]
    assert len(uploaded(c)) == 1
    assert len(waits) == 1 and 1.0 <= waits[0] <= runner.MAX_RATE_WAIT_S


def test_429_retry_after_is_capped() -> None:
    c = FakeClient()
    c.limits = [86400.0]
    run_paced(c, [model(1)])
    waits = [e for e in after_first_upload(c) if isinstance(e, float)]
    assert waits == [runner.MAX_RATE_WAIT_S]


def test_429_forever_gives_up_after_bounded_retries_and_keeps_postings_unseen() -> None:
    c = FakeClient()
    c.limits = [1.0] * 50
    with pytest.raises(api.RateLimited):
        run_paced(c, [model(1)])
    assert c.attempts == runner.UPLOAD_ATTEMPTS
    c.limits = []
    go(c, [model(1)])
    assert len(uploaded(c)) == 1


def test_non_429_errors_are_not_retried() -> None:
    c = FakeClient()
    c.fail_with = api.ApiError("jobs failed (500)")
    with pytest.raises(api.ApiError):
        run_paced(c, [model(1)])
    assert after_first_upload(c) == ["attempt"]  # one try, no wait


def test_401_is_never_retried() -> None:
    c = FakeClient()
    c.fail_with = api.Unauthorized("401")
    with pytest.raises(api.Unauthorized):
        run_paced(c, [model(1)])
    assert c.attempts == 1


def test_fr_agt_6_nuworks_state_defaults_ok_and_round_trips(home: Path) -> None:
    assert session.nuworks_state() == "ok"
    session.record_nuworks_state("expired")
    assert session.nuworks_state() == "expired"
    (home / "nuworks_session.json").write_text("not json")
    assert session.nuworks_state() == "ok"  # unreadable: fall back, never raise


def test_fr_agt_6_run_records_expired_then_ok_for_the_work_loop() -> None:
    go(FakeClient(), [], check_session=lambda: "expired")
    assert session.nuworks_state() == "expired"
    go(FakeClient(), [])
    assert session.nuworks_state() == "ok"
