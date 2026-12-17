"""FR-AGT-1: `agent pair <code>` and `agent run`."""

import json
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


def _saved() -> api.DeviceConfig:
    return api.DeviceConfig(
        "https://app.example.com",
        "tok",
        "d",
        "https://saved.supabase.co",
        "saved-anon",
    )


def test_fr_onb_3_env_wins_over_device_json(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "https://env.supabase.co")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "env-anon")
    assert cli._supabase_settings(_saved()) == ("https://env.supabase.co", "env-anon")


def test_fr_onb_3_empty_env_counts_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "")
    assert cli._supabase_settings(_saved()) == (
        "https://saved.supabase.co",
        "saved-anon",
    )


def test_fr_onb_3_old_device_json_works_with_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_URL", "https://env.supabase.co")
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", "env-anon")
    assert cli._supabase_settings(DEVICE) == ("https://env.supabase.co", "env-anon")


def test_fr_onb_3_work_with_device_json_settings_gets_past_the_env_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from nuworks_agent.resume import ClaudeUnavailable

    api.save_device(_saved())
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_URL", raising=False)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", raising=False)

    def no_claude() -> None:
        raise ClaudeUnavailable("Claude Code CLI not installed")

    monkeypatch.setattr(cli, "check_claude", no_claude)
    assert cli.main(["work", "--once"]) == 1
    err = capsys.readouterr().err
    assert "Claude Code" in err and "NUWORKS_AGENT_SUPABASE_URL" not in err


def test_fr_onb_3_neither_env_nor_device_json_is_the_set_env_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    api.save_device(DEVICE)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_URL", raising=False)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", raising=False)
    assert cli.main(["work", "--once"]) == 1
    assert "NUWORKS_AGENT_SUPABASE_URL" in capsys.readouterr().err


def test_fr_onb_3_non_string_saved_url_is_the_set_env_error_not_a_crash(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    home = tmp_path / "home"
    home.mkdir(parents=True, exist_ok=True)
    (home / "device.json").write_text(
        json.dumps(
            {
                "api_url": "https://app.example.com",
                "token": "secret-token",
                "device_id": "d",
                "supabase_url": 17,
                "supabase_anon_key": "saved-anon",
            }
        )
    )
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_URL", raising=False)
    monkeypatch.delenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", raising=False)
    assert cli.main(["work", "--once"]) == 1
    assert "NUWORKS_AGENT_SUPABASE_URL" in capsys.readouterr().err
