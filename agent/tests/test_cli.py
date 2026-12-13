"""FR-AGT-1: `agent pair <code>` and `agent run`."""

from pathlib import Path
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
