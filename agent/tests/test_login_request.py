"""FR-AGT-2: a web "Log in to NUworks" request opens the visible login, once, max 10 min.

Fakes only: no browser, no NUworks. `handle_login_request` lives in
nuworks_agent/login_request.py; the work loop calls it through
`work_session(..., login_requested_handler=...)`.
"""

from typing import Any

import pytest
from playwright.sync_api import Error as PlaywrightError
from test_work import FakeClient, never

from nuworks_agent.login_request import (
    LOGIN_TIMEOUT_S,
    handle_login_request,
    handled_login_at,
    is_newer,
    record_handled_login_at,
    reload_session,
)
from nuworks_agent.work import work_session


def test_fr_agt_2_timeout_is_ten_minutes() -> None:
    assert LOGIN_TIMEOUT_S == 600


class Env:
    def __init__(self) -> None:
        self.events: list[str] = []
        self.states: list[str] = []
        self.t = 0.0
        self.login_kwargs: dict[str, Any] = {}

    def clock(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.t += s

    def close_page(self) -> None:
        self.events.append("close_page")

    def reopen_page(self) -> None:
        self.events.append("reopen_page")

    def record(self, s: str) -> None:
        self.states.append(s)
        self.events.append(f"state:{s}")

    def run(self, login: Any) -> str:
        return handle_login_request(
            close_page=self.close_page,
            reopen_page=self.reopen_page,
            login=login,
            record_nuworks_state=self.record,
            clock=self.clock,
            sleep=self.sleep,
        )


def test_fr_agt_2_success_closes_page_logs_in_then_reopens() -> None:
    env = Env()

    def login(**kw: Any) -> None:
        env.login_kwargs = kw
        env.events.append("login")

    assert env.run(login) == "ok"
    assert env.events == ["close_page", "login", "reopen_page"]
    assert env.login_kwargs["timeout_s"] == 600
    assert env.login_kwargs["clock"] == env.clock
    assert env.login_kwargs["sleep"] == env.sleep
    assert "expired" not in env.states


def test_fr_agt_2_timeout_at_600s_on_injected_clock_is_expired() -> None:
    env = Env()

    def login(*, timeout_s: float, clock: Any, sleep: Any, **_: Any) -> None:
        deadline = clock() + timeout_s
        while clock() < deadline:
            sleep(2)
        raise TimeoutError("NUworks login timed out")

    assert env.run(login) == "expired"
    assert 600 <= env.t < 604  # waited the full 10 minutes on the fake clock only
    assert env.states == ["expired"]


def test_fr_agt_2_window_closed_by_student_is_expired_not_a_crash() -> None:
    env = Env()

    def login(**_: Any) -> None:
        raise PlaywrightError("Target page, context or browser has been closed")

    assert env.run(login) == "expired"
    assert env.states == ["expired"]


def test_fr_agt_2_failure_does_not_reopen_a_logged_in_page() -> None:
    env = Env()

    def login(**_: Any) -> None:
        raise TimeoutError

    env.run(login)
    assert "login" not in env.events
    assert env.events[0] == "close_page"


# --- work loop wiring ---------------------------------------------------------


T1 = "2026-12-16T10:00:00+00:00"
T2 = "2026-12-16T10:05:00+00:00"


class LoginClient(FakeClient):
    """/work answers one `login_requested_at` per call (the last repeats)."""

    def __init__(self, stamps: list[Any], log: list[str] | None = None) -> None:
        super().__init__([])
        self.stamps = stamps
        self.i = 0
        self.log = log if log is not None else []

    def work(self) -> dict[str, Any]:
        self.log.append("work")
        ts = self.stamps[min(self.i, len(self.stamps) - 1)]
        self.i += 1
        return {"applications": [], "login_requested_at": ts}

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self.log.append(f"beat:{nuworks_session}")
        super().heartbeat(
            last_scrape_at=last_scrape_at, nuworks_session=nuworks_session
        )


def run_loop(
    stamps: list[Any],
    handler: Any,
    *,
    last: str | None = None,
    passes: int | None = None,
    log: list[str] | None = None,
) -> tuple[LoginClient, list[str]]:
    c = LoginClient(stamps, log)
    recorded: list[str] = []
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=n["i"] + 1),
        stop=lambda: n["i"] >= (passes or len(stamps)),
        login_requested_handler=handler,
        handled_login_at=lambda: last,
        record_handled_login_at=recorded.append,
    )
    return c, recorded


def test_fr_agt_2_never_opens_login_unless_requested() -> None:
    calls: list[int] = []
    run_loop([None, None, None], lambda: calls.append(1) or "ok")
    assert calls == []


def test_fr_agt_2_requested_opens_login_once_per_request() -> None:
    calls: list[int] = []
    run_loop([None, T1, T1, T1], lambda: calls.append(1) or "ok")
    assert calls == [1]


def test_fr_agt_2_timeout_does_not_reopen_the_window_every_poll() -> None:
    calls: list[int] = []
    _, rec = run_loop([T1, T1, T1, T1], lambda: calls.append(1) or "expired")
    assert calls == [1]
    assert rec == [T1]  # handled on a timeout too


def test_fr_agt_2_newer_timestamp_reopens_the_login() -> None:
    calls: list[int] = []
    _, rec = run_loop([T1, T1, T2, T2], lambda: calls.append(1) or "expired")
    assert calls == [1, 1]
    assert rec == [T1, T2]


def test_fr_agt_2_older_or_equal_timestamp_is_not_a_new_request() -> None:
    calls: list[int] = []
    run_loop([T2, T1], lambda: calls.append(1) or "ok")
    assert calls == [1]


def test_fr_agt_2_request_already_handled_before_a_restart_is_ignored() -> None:
    calls: list[int] = []
    run_loop([T1], lambda: calls.append(1) or "ok", last=T1)
    assert calls == []
    run_loop([T2], lambda: calls.append(1) or "ok", last=T1)
    assert calls == [1]


def test_fr_agt_2_success_sends_ok_heartbeat_and_loop_continues() -> None:
    c, _ = run_loop([T1, None], lambda: "ok")
    assert c.i == 2  # kept polling after the login
    assert c.beats[-1][1] == "ok"


def test_fr_agt_2_timeout_sends_expired_heartbeat_and_loop_continues() -> None:
    c, _ = run_loop([T1, None], lambda: "expired")
    assert c.i == 2
    assert [b[1] for b in c.beats].count("expired") >= 2  # before and after the window


def test_fr_agt_2_heartbeat_expired_right_before_the_window_opens() -> None:
    log: list[str] = []

    def handler() -> str:
        log.append("login")
        return "ok"

    run_loop([T1], handler, log=log)
    assert log.index("beat:expired") == log.index("login") - 1


def test_fr_agt_2_work_is_fetched_before_the_pre_pass_heartbeat() -> None:
    log: list[str] = []
    run_loop([None], lambda: "ok", log=log)
    assert log[0] == "work"
    assert log[1].startswith("beat:")


def test_fr_agt_2_handler_default_is_a_no_op() -> None:
    c = LoginClient([T1])
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=1),
        stop=lambda: n["i"] >= 1,
    )
    assert c.i == 1


@pytest.mark.parametrize("bad", ["yes", 1, True, "", "not-a-date", None])
def test_fr_agt_2_bad_timestamp_never_triggers_login(bad: Any) -> None:
    calls: list[int] = []
    run_loop([bad], lambda: calls.append(1) or "ok")
    assert calls == []


def test_fr_agt_2_is_newer() -> None:
    assert is_newer(T1, None)
    assert is_newer(T2, T1)
    assert not is_newer(T1, T1)
    assert not is_newer(T1, T2)
    assert is_newer("2026-12-16T10:00:00Z", "2026-12-16T09:00:00-05:00") is False
    assert not is_newer("junk", None)
    assert is_newer(T1, "junk")  # a torn stored value must not block a real request


def test_fr_agt_2_unexpected_errors_are_not_hidden_as_expired() -> None:
    env = Env()

    def login(**_: Any) -> None:
        raise TypeError("a bug")

    with pytest.raises(TypeError):
        env.run(login)
    assert "reopen_page" in env.events  # the page still comes back


def test_fr_agt_2_handled_timestamp_persists_in_the_agent_home(
    tmp_path: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path))
    assert handled_login_at() is None
    record_handled_login_at(T1)
    assert handled_login_at() == T1
    (tmp_path / "login_handled.json").write_text("{torn")
    assert handled_login_at() is None


# --- reload_session: fresh cookies into the running headless browser ----------


class FakePage:
    def __init__(self) -> None:
        self.cookies: list[Any] = []
        self.closed = False
        self.context = self

    def add_cookies(self, c: list[Any]) -> None:
        self.cookies = c

    def close(self) -> None:
        self.closed = True


def test_fr_agt_2_reload_session_adds_saved_cookies_and_closes_tab(
    tmp_path: Any,
) -> None:
    f = tmp_path / "state.json"
    f.write_text('{"cookies": [{"name": "s"}], "origins": []}')
    p = FakePage()
    reload_session(lambda: p, f)
    assert p.cookies == [{"name": "s"}]
    assert p.closed


@pytest.mark.parametrize("text", [None, "not json", "{}", "[]"])
def test_fr_agt_2_reload_session_ignores_missing_or_torn_state(
    tmp_path: Any, text: str | None
) -> None:
    f = tmp_path / "state.json"
    if text is not None:
        f.write_text(text)
    reload_session(never, f)  # never opens a tab
