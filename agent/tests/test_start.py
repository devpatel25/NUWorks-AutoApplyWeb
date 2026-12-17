"""FR-AGT-8, FR-AGT-1: `agent start` orchestrator. Fakes only: no browser, network, claude."""

import random
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

import pytest

from nuworks_agent import api
from nuworks_agent.scrape import TransientScrapeError
from nuworks_agent.session import SessionExpired
from nuworks_agent.start import start_session
from nuworks_agent.work import POLL_S


@dataclass
class Clock:
    t: float = 1000.0
    sleeps: list[float] = field(default_factory=list)

    def __call__(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.sleeps.append(s)
        self.t += s


class Client:
    def __init__(self, interval_min: int = 1) -> None:
        self.interval_min = interval_min

    def config(self) -> dict[str, Any]:
        return {"search_config": {"check_interval_min": self.interval_min}}


def run(
    *,
    work: Any,
    scrape: Any,
    cycles: int,
    clock: Clock | None = None,
    interval_min: int = 1,
    record: Any = None,
    sleep: Any = None,
) -> Clock:
    clock = clock or Clock()
    n = 0

    def stop() -> bool:
        nonlocal n
        n += 1
        return n > cycles

    start_session(
        Client(interval_min),
        work_pass=work,
        scrape_pass=scrape,
        sleep=sleep or clock.sleep,
        stop=stop,
        rng=random.Random(1),
        clock=clock,
        record_nuworks_state=record or (lambda _: None),
    )
    return clock


def ok(log: list[str], name: str) -> Any:
    def f() -> str:
        log.append(name)
        return "ok"

    return f


def test_fr_agt_8_work_runs_before_a_due_scrape() -> None:
    log: list[str] = []
    run(work=ok(log, "work"), scrape=ok(log, "scrape"), cycles=1)
    assert log == ["work", "scrape"]  # first cycle: no previous scrape counts as due


def test_fr_agt_8_scrape_only_once_the_interval_has_elapsed() -> None:
    clock, log, at = Clock(), [], []

    def scrape() -> str:
        log.append("scrape")
        at.append(clock.t)
        return "ok"

    run(work=ok(log, "work"), scrape=scrape, cycles=12, clock=clock, interval_min=1)
    assert len(at) >= 2  # due again later
    assert all(b - a >= 60 for a, b in pairwise(at))  # never before the interval
    assert log.count("work") == 12  # work runs every cycle


def test_fr_agt_8_cycle_sleep_is_the_randomized_poll() -> None:
    log: list[str] = []
    clock = run(work=ok(log, "w"), scrape=ok(log, "s"), cycles=3)
    assert clock.sleeps and all(s > 0 for s in clock.sleeps)
    per_cycle = sum(clock.sleeps) / 3
    assert POLL_S <= per_cycle <= 2 * POLL_S


@pytest.mark.parametrize(
    "exc", [api.ApiError("secret@x.edu tok"), TransientScrapeError("secret@x.edu tok")]
)
def test_fr_agt_8_error_in_work_does_not_stop_scrape_or_loop(
    exc: Exception, capsys: pytest.CaptureFixture[str]
) -> None:
    log: list[str] = []

    def work() -> str:
        log.append("work")
        raise exc

    run(work=work, scrape=ok(log, "scrape"), cycles=2)
    assert log[:2] == ["work", "scrape"] and log.count("work") == 2
    out = capsys.readouterr()
    assert "secret@x.edu" not in out.out + out.err  # A09: no exception text


@pytest.mark.parametrize("exc", [api.ApiError("x"), TransientScrapeError("x")])
def test_fr_agt_8_error_in_scrape_does_not_stop_the_loop(exc: Exception) -> None:
    log: list[str] = []

    def scrape() -> str:
        log.append("scrape")
        raise exc

    run(work=ok(log, "work"), scrape=scrape, cycles=3)
    assert log.count("work") == 3  # loop kept going after the failed scrape
    assert log.count("scrape") >= 1


@pytest.mark.parametrize("which", ["work", "scrape"])
def test_fr_agt_8_unauthorized_ends_the_loop(which: str) -> None:
    def boom() -> str:
        raise api.Unauthorized("revoked")

    log: list[str] = []
    w = boom if which == "work" else ok(log, "work")
    s = boom if which == "scrape" else ok(log, "scrape")
    with pytest.raises(api.Unauthorized):
        run(work=w, scrape=s, cycles=5)


def test_fr_agt_8_session_expired_is_recorded_and_skips_scrape() -> None:
    states: list[str] = []
    log: list[str] = []

    def work() -> str:
        log.append("work")
        raise SessionExpired()

    run(work=work, scrape=ok(log, "scrape"), cycles=2, record=states.append)
    assert "scrape" not in log  # needs NUworks: skipped while expired
    assert states and set(states) == {"expired"}
    assert log.count("work") == 2  # not a crash: the loop goes on


def test_fr_agt_8_session_expired_result_from_work_is_recorded() -> None:
    states: list[str] = []
    log: list[str] = []

    def work() -> str:
        log.append("work")
        return "session_expired"

    run(work=work, scrape=ok(log, "scrape"), cycles=1, record=states.append)
    assert states == ["expired"] and "scrape" not in log


def test_fr_agt_8_stop_ends_the_loop_during_the_sleep() -> None:
    log: list[str] = []
    stopped = False
    slept: list[float] = []

    def sleep(s: float) -> None:
        nonlocal stopped
        slept.append(s)
        stopped = True  # SIGTERM arrives mid-sleep

    start_session(
        Client(),
        work_pass=ok(log, "work"),
        scrape_pass=ok(log, "scrape"),
        sleep=sleep,
        stop=lambda: stopped,
        rng=random.Random(1),
        clock=Clock(),
        record_nuworks_state=lambda _: None,
    )
    assert log == ["work", "scrape"]  # no second cycle after the stop
    assert len(slept) == 1


def test_fr_agt_8_stop_before_start_runs_nothing() -> None:
    log: list[str] = []
    start_session(
        Client(),
        work_pass=ok(log, "work"),
        scrape_pass=ok(log, "scrape"),
        sleep=lambda s: None,
        stop=lambda: True,
        rng=random.Random(1),
        clock=Clock(),
        record_nuworks_state=lambda _: None,
    )
    assert log == []


def test_fr_agt_6_start_heartbeats_every_cycle_before_work() -> None:
    log: list[str] = []
    clock = Clock()
    n = 0

    def stop() -> bool:
        nonlocal n
        n += 1
        return n > 2

    start_session(
        Client(60),
        work_pass=ok(log, "work"),
        scrape_pass=ok(log, "scrape"),
        sleep=clock.sleep,
        stop=stop,
        rng=random.Random(1),
        clock=clock,
        record_nuworks_state=lambda _: None,
        heartbeat=lambda: log.append("beat"),
    )
    # idle cycles between scrapes still beat, so the app shows the agent online
    assert log == ["beat", "work", "scrape", "beat", "work"]


def test_fr_agt_6_start_failed_heartbeat_does_not_skip_the_passes() -> None:
    log: list[str] = []

    def beat() -> None:
        raise api.ApiError("down")

    clock = Clock()
    n = 0

    def stop() -> bool:
        nonlocal n
        n += 1
        return n > 1

    start_session(
        Client(),
        work_pass=ok(log, "work"),
        scrape_pass=ok(log, "scrape"),
        sleep=clock.sleep,
        stop=stop,
        rng=random.Random(1),
        clock=clock,
        record_nuworks_state=lambda _: None,
        heartbeat=beat,
    )
    assert log == ["work", "scrape"]


def test_fr_agt_8_relogin_clears_expired_state_once_work_succeeds() -> None:
    states: list[str] = []
    calls = 0

    def work() -> str:
        nonlocal calls
        calls += 1
        return "session_expired" if calls == 1 else "ok"

    run(work=work, scrape=lambda: "ok", cycles=3, record=states.append)
    assert states == ["expired", "ok"]  # "ok" once, not every healthy cycle


def test_fr_agt_2_start_login_request_runs_once_per_request() -> None:
    from nuworks_agent.start import make_on_login_request

    log: list[str] = []
    handled: list[str] = []
    cb = make_on_login_request(
        handler=lambda: (log.append("login"), "ok")[1],
        beat=lambda s: log.append(f"beat:{s}"),
        handled_at=lambda: handled[-1] if handled else None,
        record_handled=handled.append,
    )
    t1, t2 = "2026-12-16T10:00:00+00:00", "2026-12-16T11:00:00+00:00"
    assert cb(t1) == "ok"
    assert log == ["beat:expired", "login"]  # the web shows "log in" while expired
    assert cb(t1) is None  # same request: not answered twice
    assert cb(t2) == "ok" and log.count("login") == 2
