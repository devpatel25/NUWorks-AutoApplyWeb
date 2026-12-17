"""FR-AGT-2: a web "Log in to NUworks" request opens the visible login, once, max 10 min.

Fakes only: no browser, no NUworks. `handle_login_request` lives in
nuworks_agent/login_request.py; the work loop calls it through
`work_session(..., login_requested_handler=...)`.
"""

from typing import Any

import pytest
from test_work import FakeClient, never

from nuworks_agent.login_request import (
    LOGIN_TIMEOUT_S,
    handle_login_request,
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
        raise RuntimeError("Target page, context or browser has been closed")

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


class LoginClient(FakeClient):
    def __init__(self, flags: list[bool]) -> None:
        super().__init__([])
        self.flags = flags
        self.i = 0

    def work(self) -> dict[str, Any]:
        flag = self.flags[min(self.i, len(self.flags) - 1)]
        self.i += 1
        return {"applications": [], "login_requested": flag}


def run_loop(flags: list[bool], handler: Any, passes: int | None = None) -> LoginClient:
    c = LoginClient(flags)
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=n["i"] + 1),
        stop=lambda: n["i"] >= (passes or len(flags)),
        login_requested_handler=handler,
    )
    return c


def test_fr_agt_2_never_opens_login_unless_requested() -> None:
    calls: list[int] = []
    run_loop([False, False, False], lambda: calls.append(1) or "ok")
    assert calls == []


def test_fr_agt_2_requested_opens_login_once_per_request() -> None:
    calls: list[int] = []
    run_loop([False, True, False], lambda: calls.append(1) or "ok")
    assert calls == [1]


def test_fr_agt_2_success_sends_ok_heartbeat_and_loop_continues() -> None:
    c = run_loop([True, False], lambda: "ok")
    assert c.i == 2  # kept polling after the login
    assert c.beats[-1][1] == "ok"
    assert "expired" not in [b[1] for b in c.beats]


def test_fr_agt_2_timeout_sends_expired_heartbeat_and_loop_continues() -> None:
    c = run_loop([True, False], lambda: "expired")
    assert c.i == 2
    assert "expired" in [b[1] for b in c.beats]


def test_fr_agt_2_requested_flag_set_on_first_pass_is_honoured() -> None:
    calls: list[int] = []
    run_loop([True], lambda: calls.append(1) or "ok")
    assert calls == [1]


def test_fr_agt_2_login_runs_before_approved_work_is_handled() -> None:
    order: list[str] = []
    c = LoginClient([True])
    c.apps = []

    def handler() -> str:
        order.append("login")
        return "ok"

    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=1),
        stop=lambda: n["i"] >= 1,
        login_requested_handler=handler,
    )
    assert order == ["login"]


def test_fr_agt_2_handler_default_is_a_no_op() -> None:
    c = LoginClient([True])
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=1),
        stop=lambda: n["i"] >= 1,
    )
    assert c.i == 1


@pytest.mark.parametrize("bad", ["yes", 1, None])
def test_fr_agt_2_non_bool_flag_never_triggers_login(bad: Any) -> None:
    class C(LoginClient):
        def work(self) -> dict[str, Any]:
            self.i += 1
            return {"applications": [], "login_requested": bad}

    calls: list[int] = []
    c = C([False])
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=lambda _: n.update(i=1),
        stop=lambda: n["i"] >= 1,
        login_requested_handler=lambda: calls.append(1) or "ok",
    )
    assert calls == []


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
