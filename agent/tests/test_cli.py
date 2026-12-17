"""FR-AGT-1: `agent pair <code>` and `agent run`."""

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from nuworks_agent import api, cli

DEVICE = api.DeviceConfig(
    api_url="https://app.example.com", token="secret-token", device_id="d"
)


@pytest.fixture(autouse=True)
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path / "home"))


@pytest.fixture(autouse=True)
def no_real_service(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pair now logs in and installs launchd; never reach the real browser or launchctl."""
    from nuworks_agent import service

    monkeypatch.setattr(cli, "_login", lambda: 0)
    monkeypatch.setattr(service, "is_macos", lambda: True)
    monkeypatch.setattr(service, "install_default", lambda: None)
    monkeypatch.setattr(service, "uninstall_default", lambda: True)


def test_pair_stores_device_and_never_prints_the_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    seen: dict[str, Any] = {}

    def fake_pair(url: str, code: str, name: str, **_: Any) -> api.DeviceConfig:
        seen.update(url=url, code=code, name=name)
        return DEVICE

    monkeypatch.setattr(api, "pair", fake_pair)
    rc = cli.main(["pair", "ABCD2345", "--api-url", "https://app.example.com"])
    out = capsys.readouterr()
    assert rc == 0 and seen["code"] == "ABCD2345"
    assert "secret-token" not in out.out + out.err


def test_pair_failure_exits_nonzero_with_reason(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def bad(*a: Any, **k: Any) -> api.DeviceConfig:
        raise api.ApiError("pair failed (400)")

    monkeypatch.setattr(api, "pair", bad)
    assert cli.main(["pair", "ABCD2345", "--api-url", "https://x.example"]) == 1
    assert "400" in capsys.readouterr().err


def test_run_without_pairing_says_how_to_pair(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert cli.main(["run", "--once"]) == 1
    assert "agent pair" in capsys.readouterr().err


def test_run_revoked_token_asks_to_pair_again(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    api.save_device(DEVICE)

    def revoked(*a: Any, **k: Any) -> None:
        raise api.Unauthorized("revoked")

    monkeypatch.setattr(cli, "run_session", revoked)
    assert cli.main(["run", "--once"]) == 1
    assert "agent pair" in capsys.readouterr().err


def test_fr_agt_5_work_without_pairing_says_how_to_pair(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert cli.main(["work", "--once"]) == 1
    assert "agent pair" in capsys.readouterr().err


def test_fr_agt_5_work_missing_supabase_env_is_a_clear_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    api.save_device(DEVICE)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_URL", raising=False)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", raising=False)
    assert cli.main(["work", "--once"]) == 1
    err = capsys.readouterr().err
    assert "NUWORKS_AGENT_SUPABASE_URL" in err and "Traceback" not in err


def test_fr_agt_7_work_without_claude_code_is_a_clear_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent.resume import ClaudeUnavailable

    api.save_device(DEVICE)
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "https://x.supabase.co")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "anon")

    def no_claude() -> None:
        raise ClaudeUnavailable("Claude Code CLI not installed")

    monkeypatch.setattr(cli, "check_claude", no_claude)
    assert cli.main(["work", "--once"]) == 1
    assert "Claude Code" in capsys.readouterr().err


def test_fr_agt_5_work_once_recovers_then_runs_one_pass_and_reports_expiry(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from contextlib import contextmanager

    api.save_device(DEVICE)
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "https://x.supabase.co")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "anon")
    monkeypatch.setattr(cli, "check_claude", lambda: None)
    order: list[str] = []

    dry: list[bool] = []

    @contextmanager
    def fake_nw(dry_run: bool = False) -> Any:
        dry.append(dry_run)
        yield SimpleNamespace(new_page=object, bring_to_front=object)

    @contextmanager
    def fake_render(new_page: Any, on_done: Any = None) -> Any:
        yield lambda c: b"%PDF"

    monkeypatch.setattr(cli, "open_nuworks", fake_nw)
    monkeypatch.setattr(cli, "pdf_renderer", fake_render)
    monkeypatch.setattr(cli, "recover_stuck", lambda *a: order.append("recover"))
    monkeypatch.setattr(
        cli, "work_once", lambda *a, **k: (order.append("pass"), "session_expired")[1]
    )
    assert cli.main(["work", "--once"]) == 1  # expired session: login again
    assert order == ["recover", "pass"] and dry == [False]
    assert "agent login" in capsys.readouterr().err


def test_fr_apr_6_dry_run_sends_no_writes_to_the_app(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from contextlib import contextmanager

    from nuworks_agent.submit import SubmitResult

    api.save_device(DEVICE)
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "https://x.supabase.co")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "anon")
    monkeypatch.setattr(cli, "check_claude", lambda: None)
    writes: list[tuple[Any, ...]] = []

    class Server:
        def __init__(self, *_: Any, **__: Any) -> None: ...

        def work(self) -> dict[str, Any]:
            return {
                "applications": [
                    {
                        "id": "a1",
                        "status": "approved",
                        "nuworks_job_id": "j",
                        "documents": [],
                    },
                    {
                        "id": "a2",
                        "status": "tailoring",
                        "nuworks_job_id": "j",
                        "documents": [],
                    },
                ]
            }

        def __getattr__(self, name: str) -> Any:  # any other call is a write or a read
            def call(*a: Any, **k: Any) -> Any:
                writes.append((name, *a))
                return {}

            return call

    @contextmanager
    def fake_nw(dry_run: bool = False) -> Any:
        yield SimpleNamespace(new_page=object, bring_to_front=object)

    @contextmanager
    def fake_render(new_page: Any, on_done: Any = None) -> Any:
        yield lambda c: b"%PDF"

    submitted: list[str] = []
    monkeypatch.setattr(cli.api, "ApiClient", Server)
    monkeypatch.setattr(cli, "open_nuworks", fake_nw)
    monkeypatch.setattr(cli, "pdf_renderer", fake_render)
    monkeypatch.setattr(
        cli,
        "make_submit",
        lambda **k: (
            lambda app: (submitted.append(app["id"]), SubmitResult("submitted"))[1]
        ),
    )
    assert cli.main(["work", "--once", "--dry-run"]) == 0
    assert submitted == ["a1"]  # the submit path ran...
    assert writes == []  # ...and nothing was reported, registered or uploaded
    assert "dry run" in capsys.readouterr().out


def test_nuworks_check_runs_dry_with_no_pairing_and_no_app_calls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from contextlib import contextmanager

    seen: list[Any] = []

    @contextmanager
    def fake_nw(dry_run: bool = False) -> Any:
        seen.append(dry_run)
        yield object()

    monkeypatch.setattr(cli, "open_nuworks", fake_nw)
    monkeypatch.setattr(
        cli, "nuworks_check", lambda nw, job, **kw: seen.append(job) or 0
    )
    monkeypatch.setattr(
        api, "load_device", lambda: pytest.fail("must not touch the app")
    )
    job = "0000000000000000000000000000a001"
    assert cli.main(["nuworks-check", job]) == 0
    assert seen == [True, job]


def test_nuworks_check_rejects_a_malformed_job_id(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert cli.main(["nuworks-check", "../x"]) == 1
    assert "job id" in capsys.readouterr().err


def test_nuworks_check_default_label_is_neutral_and_unique_per_run(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from contextlib import contextmanager

    labels: list[str] = []

    @contextmanager
    def fake_nw(dry_run: bool = False) -> Any:
        yield object()

    monkeypatch.setattr(cli, "open_nuworks", fake_nw)
    monkeypatch.setattr(
        cli, "nuworks_check", lambda nw, job, **kw: labels.append(kw["label"]) or 0
    )
    job = "0000000000000000000000000000a001"
    cli.main(["nuworks-check", job])
    cli.main(["nuworks-check", job])
    cli.main(["nuworks-check", job, "--label", "Mine"])
    assert labels[0].startswith("Resume check ") and labels[0] != labels[1]
    assert labels[2] == "Mine"
    assert not any("Patel" in x for x in labels)


# --- FR-AGT-1: pair installs the launchd job; uninstall; status ---------------------


class Spy:
    def __init__(self, monkeypatch: pytest.MonkeyPatch, login_rc: int = 0) -> None:
        from nuworks_agent import service

        self.events: list[str] = []
        self.login_rc = login_rc
        monkeypatch.setattr(api, "pair", lambda *a, **k: self._pair())
        monkeypatch.setattr(cli, "_login", self._login)
        monkeypatch.setattr(service, "is_macos", lambda: True)
        monkeypatch.setattr(service, "install_default", self._install)
        monkeypatch.setattr(service, "uninstall_default", self._uninstall)

    def _pair(self) -> api.DeviceConfig:
        self.events.append("pair")
        return DEVICE

    def _login(self) -> int:
        self.events.append("login")
        if self.login_rc == -1:
            raise TimeoutError
        return self.login_rc

    def _install(self) -> None:
        self.events.append("install")

    def _uninstall(self) -> bool:
        self.events.append("uninstall")
        return True


PAIR = ["pair", "ABCD2345", "--api-url", "https://app.example.com"]


def test_fr_agt_1_pair_order_is_pair_login_install(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    spy = Spy(monkeypatch)
    assert cli.main(PAIR) == 0
    assert spy.events == ["pair", "login", "install"]


@pytest.mark.parametrize("login_rc", [1, -1])
def test_fr_agt_1_login_failure_still_installs_and_returns_zero(
    monkeypatch: pytest.MonkeyPatch, login_rc: int
) -> None:
    spy = Spy(monkeypatch, login_rc)
    assert cli.main(PAIR) == 0
    assert spy.events == ["pair", "login", "install"]


def test_fr_agt_1_pair_failure_installs_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    spy = Spy(monkeypatch)

    def bad(*a: Any, **k: Any) -> api.DeviceConfig:
        raise api.ApiError("pair failed (400)")

    monkeypatch.setattr(api, "pair", bad)
    assert cli.main(PAIR) == 1
    assert spy.events == []


def test_fr_agt_1_no_service_skips_login_and_install(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    spy = Spy(monkeypatch)
    assert cli.main([*PAIR, "--no-service"]) == 0
    assert spy.events == ["pair"]


def test_fr_agt_1_non_macos_skips_install_and_login_with_message(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent import service

    spy = Spy(monkeypatch)
    monkeypatch.setattr(service, "is_macos", lambda: False)
    assert cli.main(PAIR) == 0
    assert spy.events == ["pair"]
    out = capsys.readouterr()
    assert "macOS" in out.out + out.err


def test_fr_agt_1_uninstall_command_and_non_macos_message(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent import service

    spy = Spy(monkeypatch)
    assert cli.main(["uninstall"]) == 0
    assert spy.events == ["uninstall"]
    monkeypatch.setattr(service, "is_macos", lambda: False)
    assert cli.main(["uninstall"]) == 0
    assert spy.events == ["uninstall"]  # not called again
    out = capsys.readouterr()
    assert "macOS" in out.out + out.err


def test_fr_agt_1_status_prints_state_without_secrets(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent import service

    api.save_device(DEVICE)
    monkeypatch.setattr(service, "is_macos", lambda: True)
    monkeypatch.setattr(
        service, "status_default", lambda: service.Status(True, True, None)
    )
    assert cli.main(["status"]) == 0
    out = capsys.readouterr().out
    assert "not loaded" not in out and "loaded" in out
    assert "paired: yes" in out and "never" in out
    assert "secret-token" not in out
    monkeypatch.setattr(
        service, "status_default", lambda: service.Status(False, False, 1_700_000_000)
    )
    assert cli.main(["status"]) == 0
    out = capsys.readouterr().out
    assert "not loaded" in out and "paired: no" in out and "never" not in out


def test_fr_agt_1_status_on_non_macos_never_calls_launchctl(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent import service

    def boom() -> service.Status:
        raise AssertionError("launchctl must not run off macOS")

    api.save_device(DEVICE)
    monkeypatch.setattr(service, "is_macos", lambda: False)
    monkeypatch.setattr(service, "status_default", boom)
    assert cli.main(["status"]) == 0
    out = capsys.readouterr().out
    assert "macOS" in out and "paired: yes" in out
    assert "secret-token" not in out


def test_fr_agt_1_login_failure_tells_student_to_run_agent_login(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    Spy(monkeypatch, login_rc=1)
    assert cli.main(PAIR) == 0
    assert "agent login" in capsys.readouterr().err
