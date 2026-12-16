"""FR-AGT-2: NUworks login in a visible browser, plus a headless session check.

Fakes stand in for Playwright: no browser is launched and NUworks is never hit.
The probe body holds PII and the storage state holds session cookies, so the
sentinels below must never reach logs or CLI output.
"""

import functools
import json
import logging
import os
import stat
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Error as PlaywrightError

from nuworks_agent import cli, session

SECRET_COOKIE = "SECRETCOOKIE123"
PII_SENTINEL = "pii-sentinel@example.com"
STATE: dict[str, Any] = {
    "cookies": [
        {"name": "PHPSESSID", "value": SECRET_COOKIE, "domain": session.HOST},
    ],
    "origins": [],
}
PROBE_URL = "https://northeastern-csm.symplicity.com/api/v2/auth/current-user"
SEARCH_URL = "https://northeastern-csm.symplicity.com/students/app/jobs/search"


class FakeResponse:
    def __init__(self, status: int, body: Any = None, url: str = PROBE_URL) -> None:
        self.status = status
        self.url = url
        self._body = body if body is not None else {}

    def json(self) -> Any:
        return self._body


def ok() -> FakeResponse:
    return FakeResponse(
        200, {"login": True, "email": PII_SENTINEL, "data": {"account_blocked": False}}
    )


class FakeRequest:
    def __init__(
        self, responses: list[FakeResponse | Exception], repeat_last: bool = True
    ) -> None:
        self.responses = responses
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.repeat_last = repeat_last

    def get(self, url: str, **kwargs: Any) -> FakeResponse:
        self.calls.append((url, kwargs))
        item = (
            self.responses.pop(0)
            if len(self.responses) > 1 or not self.repeat_last
            else self.responses[0]
        )
        if isinstance(item, Exception):
            raise item
        return item


class FakePage:
    def __init__(self) -> None:
        self.gotos: list[str] = []

    def goto(self, url: str, **kwargs: Any) -> None:
        self.gotos.append(url)


class FakeContext:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.pages: list[FakePage] = []

    def new_page(self) -> FakePage:
        page = FakePage()
        self.pages.append(page)
        return page

    def storage_state(self, **kwargs: Any) -> dict[str, Any]:
        assert "path" not in kwargs, (
            "write the file with os.open(0o600), not storage_state(path=...)"
        )
        return STATE

    def close(self) -> None:
        pass


class FakeBrowser:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.contexts: list[FakeContext] = []
        self.context_kwargs: list[dict[str, Any]] = []
        self.closed = False

    def new_context(self, **kwargs: Any) -> FakeContext:
        self.context_kwargs.append(kwargs)
        ctx = FakeContext(self.request)
        self.contexts.append(ctx)
        return ctx

    def close(self) -> None:
        self.closed = True


class FakeLaunch:
    def __init__(self, responses: list[FakeResponse | Exception]) -> None:
        self.request = FakeRequest(responses)
        self.browser = FakeBrowser(self.request)
        self.headless_calls: list[bool] = []

    def __call__(self, headless: bool) -> FakeBrowser:
        self.headless_calls.append(headless)
        return self.browser

    @property
    def gotos(self) -> list[str]:
        return [
            url
            for ctx in self.browser.contexts
            for page in ctx.pages
            for url in page.gotos
        ]


class FakeClock:
    def __init__(self, step: float) -> None:
        self.now = 0.0
        self.step = step

    def __call__(self) -> float:
        value = self.now
        self.now += self.step
        return value


@pytest.fixture
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    cfg = tmp_path / "cfg"
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(cfg))
    yield cfg


def state_file(home: Path) -> Path:
    return home / "nuworks_storage_state.json"


def write_saved_state(home: Path) -> Path:
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = state_file(home)
    path.write_text(json.dumps(STATE))
    return path


def run_login(
    launch: FakeLaunch, sleeps: list[float] | None = None, **kwargs: Any
) -> None:
    slept = sleeps if sleeps is not None else []
    session.login(
        launch=launch,
        sleep=slept.append,
        clock=kwargs.pop("clock", FakeClock(step=0.0)),
        **kwargs,
    )


# --- constants and config dir -------------------------------------------------


def test_fr_agt_2_constants_match_nuworks_research() -> None:
    assert session.HOST == "northeastern-csm.symplicity.com"
    assert session.SEARCH_URL == SEARCH_URL
    assert session.PROBE_URL == PROBE_URL
    assert session.PROBE_HEADERS == {"x-requested-system-user": "students"}
    assert session.STATE_FILENAME == "nuworks_storage_state.json"


def test_fr_agt_2_config_dir_uses_env_override(home: Path) -> None:
    assert session.config_dir() == home
    assert session.state_path() == state_file(home)


def test_fr_agt_2_config_dir_defaults_to_dot_config(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("NUWORKS_AGENT_HOME", raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    assert session.config_dir() == tmp_path / ".config" / "nuworks-agent"


def test_fr_agt_2_session_expired_is_a_plain_exception() -> None:
    assert issubclass(session.SessionExpired, Exception)
    with pytest.raises(session.SessionExpired):
        raise session.SessionExpired()


# --- AC1: login writes state 0600 after N polls --------------------------------


def test_fr_agt_2_login_saves_state_0600_after_polling(home: Path) -> None:
    launch = FakeLaunch([FakeResponse(401), FakeResponse(401), ok()])
    sleeps: list[float] = []
    run_login(launch, sleeps, poll_s=2)

    path = state_file(home)
    assert path.exists()
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(home.stat().st_mode) == 0o700
    assert json.loads(path.read_text()) == STATE
    assert launch.headless_calls == [False]
    assert launch.gotos[0] == SEARCH_URL
    assert launch.browser.closed
    # Polled three times through the context's request API, sleeping between failures.
    assert len(launch.request.calls) == 3
    assert sleeps == [2, 2]
    for url, kwargs in launch.request.calls:
        assert url == PROBE_URL
        assert kwargs.get("headers") == {"x-requested-system-user": "students"}


def test_fr_agt_2_login_never_opens_home_logout_or_keepalive(home: Path) -> None:
    launch = FakeLaunch([FakeResponse(403), ok()])
    run_login(launch)
    forbidden = ("/students/app/home", "/logout.php", "/utils/updateSessionTimeout.php")
    visited = launch.gotos + [url for url, _ in launch.request.calls]
    assert not [u for u in visited if any(f in u for f in forbidden)]


def test_fr_agt_2_login_keeps_polling_on_200_without_login_true(home: Path) -> None:
    launch = FakeLaunch(
        [FakeResponse(200, {"login": False}), FakeResponse(200, {}), ok()]
    )
    run_login(launch)
    assert len(launch.request.calls) == 3
    assert state_file(home).exists()


# --- AC2: login timeout ---------------------------------------------------------


def test_fr_agt_2_login_times_out_without_writing_state(home: Path) -> None:
    launch = FakeLaunch([FakeResponse(401)])
    with pytest.raises(TimeoutError):
        run_login(launch, timeout_s=10, poll_s=2, clock=FakeClock(step=3.0))
    assert not state_file(home).exists()
    assert launch.browser.closed
    assert launch.request.calls  # it did poll before giving up


def test_fr_agt_2_login_never_probes_after_the_deadline(home: Path) -> None:
    launch = FakeLaunch([FakeResponse(401), ok()])
    now = [0.0]

    def sleep(seconds: float) -> None:
        now[0] += seconds

    with pytest.raises(TimeoutError):
        session.login(
            launch=launch, timeout_s=1, poll_s=2, sleep=sleep, clock=lambda: now[0]
        )
    assert not state_file(home).exists()
    assert len(launch.request.calls) == 1


def test_fr_agt_2_login_closes_browser_when_probe_errors(home: Path) -> None:
    launch = FakeLaunch([PlaywrightError("net::ERR_INTERNET_DISCONNECTED")])
    # Either propagates the network error or keeps polling until the timeout.
    with pytest.raises((PlaywrightError, TimeoutError)):
        run_login(launch, timeout_s=5, clock=FakeClock(step=1.0))
    assert launch.browser.closed
    assert not state_file(home).exists()


# --- AC9: pre-existing loose file is tightened -----------------------------------


def test_fr_agt_2_login_tightens_existing_0644_state_file(home: Path) -> None:
    path = write_saved_state(home)
    os.chmod(path, 0o644)
    os.chmod(home, 0o755)
    run_login(FakeLaunch([ok()]))
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(home.stat().st_mode) == 0o700
    assert json.loads(path.read_text()) == STATE


def test_fr_agt_2_login_file_is_0600_even_with_permissive_umask(home: Path) -> None:
    old = os.umask(0)
    try:
        run_login(FakeLaunch([ok()]))
    finally:
        os.umask(old)
    assert stat.S_IMODE(state_file(home).stat().st_mode) == 0o600
    assert stat.S_IMODE(home.stat().st_mode) == 0o700


# --- AC3: check_session ok ------------------------------------------------------


def test_fr_agt_2_check_session_ok_uses_headless_fresh_context(home: Path) -> None:
    path = write_saved_state(home)
    launch = FakeLaunch([ok()])
    assert session.check_session(launch=launch) == "ok"
    assert launch.headless_calls == [True]
    assert len(launch.browser.context_kwargs) == 1
    assert str(launch.browser.context_kwargs[0]["storage_state"]) == str(path)
    assert len(launch.request.calls) == 1
    url, kwargs = launch.request.calls[0]
    assert url == PROBE_URL
    assert kwargs.get("headers") == {"x-requested-system-user": "students"}
    assert launch.browser.closed


# --- AC4: check_session expired --------------------------------------------------


@pytest.mark.parametrize(
    "response",
    [
        FakeResponse(401),
        FakeResponse(403),
        FakeResponse(
            200,
            {"login": True},
            url="https://login.microsoftonline.com/abc/oauth2/authorize",
        ),
        FakeResponse(
            200,
            {"login": True},
            url="https://northeastern-csm.symplicity.com/login?x=1",
        ),
        # Reading: a 200 whose `login` is false or missing is not a live session.
        FakeResponse(200, {"login": False}),
        FakeResponse(200, {}),
    ],
    ids=[
        "401",
        "403",
        "sso-redirect",
        "nuworks-login-redirect",
        "login-false",
        "login-missing",
    ],
)
def test_fr_agt_2_check_session_expired(home: Path, response: FakeResponse) -> None:
    write_saved_state(home)
    launch = FakeLaunch([response])
    assert session.check_session(launch=launch) == "expired"
    assert launch.browser.closed


# --- AC5: missing state file ------------------------------------------------------


def test_fr_agt_2_check_session_expired_without_state_file_never_launches(
    home: Path,
) -> None:
    launch = FakeLaunch([ok()])
    assert session.check_session(launch=launch) == "expired"
    assert launch.headless_calls == []


# --- AC6: 500 and network errors raise -------------------------------------------


def test_fr_agt_2_check_session_raises_on_500_without_body(home: Path) -> None:
    write_saved_state(home)
    launch = FakeLaunch([FakeResponse(500, {"email": PII_SENTINEL})])
    with pytest.raises(Exception, match="500") as exc:
        session.check_session(launch=launch)
    assert "500" in str(exc.value)
    assert PII_SENTINEL not in str(exc.value)
    assert launch.browser.closed


def test_fr_agt_2_check_session_propagates_network_error(home: Path) -> None:
    write_saved_state(home)
    launch = FakeLaunch([PlaywrightError("net::ERR_NAME_NOT_RESOLVED")])
    with pytest.raises(PlaywrightError):
        session.check_session(launch=launch)
    assert launch.browser.closed


# --- AC7: is_login_url --------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://login.microsoftonline.com/x", True),
        ("https://northeastern-csm.symplicity.com/login", True),
        ("https://northeastern-csm.symplicity.com/login?x=1", True),
        ("https://northeastern-csm.symplicity.com/logout.php", True),
        ("https://northeastern-csm.symplicity.com/students/app/jobs/search", False),
        ("https://northeastern-csm.symplicity.com/api/v2/auth/current-user", False),
        ("https://northeastern-csm.symplicity.com.evil.example/login", False),
        ("https://evil.example/login", False),
        ("https://login.microsoftonline.com.evil.example/x", False),
        ("https://evil.example/?next=https://login.microsoftonline.com/x", False),
    ],
)
def test_fr_agt_2_is_login_url(url: str, expected: bool) -> None:
    assert session.is_login_url(url) is expected


# --- AC8: no secrets in logs or CLI output -------------------------------------------


def test_fr_agt_2_no_cookies_or_probe_body_in_logs(
    home: Path, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    run_login(FakeLaunch([FakeResponse(401, {"email": PII_SENTINEL}), ok()]))
    assert session.check_session(launch=FakeLaunch([ok()])) == "ok"
    with pytest.raises(Exception, match="500"):
        session.check_session(
            launch=FakeLaunch([FakeResponse(500, {"email": PII_SENTINEL})])
        )
    assert SECRET_COOKIE not in caplog.text
    assert PII_SENTINEL not in caplog.text
    # The saved file holds the storage state only, never the probe body.
    assert PII_SENTINEL not in state_file(home).read_text()


def run_cli(argv: list[str], monkeypatch: pytest.MonkeyPatch) -> int:
    monkeypatch.setattr(sys, "argv", ["agent", *argv])
    try:
        result = cli.main()
    except SystemExit as exc:
        code = exc.code
        return 0 if code is None else code if isinstance(code, int) else 1
    return 0 if result is None else int(result)


def patch_login(monkeypatch: pytest.MonkeyPatch, fake: Any) -> None:
    monkeypatch.setattr(session, "login", fake)
    monkeypatch.setattr(cli, "login", fake, raising=False)


def test_fr_agt_2_cli_login_prints_only_success_line(
    home: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    real_login = session.login
    launch = FakeLaunch([FakeResponse(401, {"email": PII_SENTINEL}), ok()])
    patch_login(
        monkeypatch,
        functools.partial(
            real_login, launch=launch, sleep=lambda _s: None, clock=FakeClock(0.0)
        ),
    )
    assert run_cli(["login"], monkeypatch) == 0
    out = capsys.readouterr()
    assert out.out == "Logged in to NUworks; session saved.\n"
    assert out.err == ""
    assert state_file(home).exists()
    assert SECRET_COOKIE not in caplog.text
    assert PII_SENTINEL not in caplog.text


def test_fr_agt_2_cli_login_timeout_exits_non_zero(
    home: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def timed_out(**_kwargs: Any) -> None:
        raise TimeoutError

    patch_login(monkeypatch, timed_out)
    assert run_cli(["login"], monkeypatch) != 0
    out = capsys.readouterr()
    lines = (out.out + out.err).splitlines()
    assert len(lines) == 1
    assert "timed out" in lines[0].lower()
    assert not state_file(home).exists()


def test_write_private_json_keeps_the_old_file_when_serialising_fails(
    home: Path,
) -> None:
    session.write_private_json("device.json", {"token": "old"})
    with pytest.raises(TypeError):
        session.write_private_json("device.json", {"token": object()})
    assert json.loads((home / "device.json").read_text()) == {"token": "old"}
    assert sorted(p.name for p in home.iterdir()) == [
        "device.json"
    ]  # no temp file left


def test_fr_agt_6_login_clears_a_stored_expired_state(home: Path) -> None:
    session.record_nuworks_state("expired")
    run_login(FakeLaunch([ok()]), [], poll_s=2)
    assert session.nuworks_state() == "ok"  # else the "log in again" banner sticks
