"""FR-AGT-1: launchd background job helpers (never touches real launchctl or ~/Library)."""

import os
import plistlib
import stat
from pathlib import Path

import pytest

from nuworks_agent import api, service

UID = 501
TARGET = f"gui/{UID}/edu.nuworks.agent"
PRIVATE_VALUES = ("devtok-aaa", "devanon-bbb", "https://app.example.com")


class FakeRun:
    def __init__(self, rc: dict[str, int] | None = None) -> None:
        self.calls: list[list[str]] = []
        self.rc = rc or {}

    def __call__(self, cmd: list[str]) -> int:
        self.calls.append(cmd)
        return self.rc.get(cmd[1], 0)


@pytest.fixture
def agent_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    h = tmp_path / "home"
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(h))
    monkeypatch.setenv("NUWORKS_AGENT_SUPABASE_ANON_KEY", PRIVATE_VALUES[1])
    monkeypatch.setenv("NUWORKS_AGENT_API_URL", PRIVATE_VALUES[2])
    return h


def _plist(home: Path, tmp_path: Path) -> dict[str, object]:
    return service.build_plist(
        home,
        tmp_path / "agent",
        ["/opt/bin/uv", "run", "agent", "start"],
        "/x/bin/claude",
    )


def test_fr_agt_1_plist_round_trips_with_required_keys(
    agent_home: Path, tmp_path: Path
) -> None:
    d = plistlib.loads(plistlib.dumps(_plist(agent_home, tmp_path)))
    assert d["Label"] == "edu.nuworks.agent" == service.LABEL
    assert d["RunAtLoad"] is True and d["KeepAlive"] is True
    assert d["ThrottleInterval"] == 30
    assert d["WorkingDirectory"] == str(tmp_path / "agent")
    assert d["ProgramArguments"] == ["/opt/bin/uv", "run", "agent", "start"]
    assert d["StandardOutPath"].startswith(str(agent_home / "logs"))
    assert d["StandardErrorPath"].startswith(str(agent_home / "logs"))


def test_fr_agt_1_plist_env_is_only_home_and_path_and_has_no_secrets(
    agent_home: Path, tmp_path: Path
) -> None:
    d = _plist(agent_home, tmp_path)
    env = d["EnvironmentVariables"]
    assert isinstance(env, dict) and set(env) == {"NUWORKS_AGENT_HOME", "PATH"}
    assert env["NUWORKS_AGENT_HOME"] == str(agent_home) and os.path.isabs(
        env["NUWORKS_AGENT_HOME"]
    )
    assert "/x/bin" in env["PATH"].split(":")
    blob = plistlib.dumps(d).decode()
    for s in (*PRIVATE_VALUES, "SUPABASE", "anon", "token"):
        assert s not in blob


def test_fr_agt_1_program_args_use_uv_run_agent_start() -> None:
    assert service.program_args("/opt/bin/uv") == [
        "/opt/bin/uv",
        "run",
        "agent",
        "start",
    ]


def test_fr_agt_1_install_writes_0644_plist_and_logs_dir(
    agent_home: Path, tmp_path: Path
) -> None:
    la = tmp_path / "LaunchAgents"
    path = service.install(
        launch_agents=la,
        home=agent_home,
        agent_dir=tmp_path / "agent",
        program_args=["/opt/bin/uv", "run", "agent", "start"],
        claude_path="/x/bin/claude",
        uid=UID,
        run=FakeRun(),
    )
    assert path == la / "edu.nuworks.agent.plist"
    assert stat.S_IMODE(path.stat().st_mode) == 0o644
    assert plistlib.loads(path.read_bytes())["Label"] == "edu.nuworks.agent"
    assert (agent_home / "logs").is_dir()


def _install(tmp_path: Path, home: Path, run: FakeRun) -> Path:
    return service.install(
        launch_agents=tmp_path / "LaunchAgents",
        home=home,
        agent_dir=tmp_path / "agent",
        program_args=["/opt/bin/uv", "run", "agent", "start"],
        claude_path="/x/bin/claude",
        uid=UID,
        run=run,
    )


def test_fr_agt_1_bootout_runs_before_bootstrap_and_failure_is_ignored(
    agent_home: Path, tmp_path: Path
) -> None:
    run = FakeRun({"bootout": 113})  # not loaded
    path = _install(tmp_path, agent_home, run)
    assert run.calls == [
        ["launchctl", "bootout", TARGET],
        ["launchctl", "bootstrap", f"gui/{UID}", str(path)],
    ]


def test_fr_agt_1_bootstrap_failure_falls_back_to_load_w(
    agent_home: Path, tmp_path: Path
) -> None:
    run = FakeRun({"bootstrap": 5})
    path = _install(tmp_path, agent_home, run)
    assert run.calls[-1] == ["launchctl", "load", "-w", str(path)]


def test_fr_agt_1_uninstall_boots_out_deletes_plist_keeps_device_and_is_idempotent(
    agent_home: Path, tmp_path: Path
) -> None:
    run = FakeRun()
    path = _install(tmp_path, agent_home, run)
    api.save_device(api.DeviceConfig("https://a.example", "tok", "d"))
    run.calls.clear()
    assert service.uninstall(launch_agents=path.parent, uid=UID, run=run) is True
    assert run.calls == [["launchctl", "bootout", TARGET]]
    assert not path.exists() and (agent_home / api.DEVICE_FILE).exists()
    assert service.uninstall(launch_agents=path.parent, uid=UID, run=run) is False


def test_fr_agt_1_status_reports_loaded_paired_and_last_log_time(
    agent_home: Path, tmp_path: Path
) -> None:
    la = tmp_path / "LaunchAgents"
    st = service.status(launch_agents=la, home=agent_home, uid=UID, run=FakeRun())
    assert (st.loaded, st.paired, st.last_log_time) == (True, False, None)
    st = service.status(
        launch_agents=la, home=agent_home, uid=UID, run=FakeRun({"print": 113})
    )
    assert st.loaded is False
    api.save_device(api.DeviceConfig("https://a.example", "tok", "d"))
    (agent_home / "logs").mkdir()
    (agent_home / "logs" / "agent.log").write_text("x")
    os.utime(agent_home / "logs" / "agent.log", (1_700_000_000, 1_700_000_000))
    st = service.status(launch_agents=la, home=agent_home, uid=UID, run=FakeRun())
    assert st.paired is True and st.last_log_time == 1_700_000_000


def test_fr_agt_1_install_raises_when_bootstrap_and_load_both_fail(
    agent_home: Path, tmp_path: Path
) -> None:
    with pytest.raises(RuntimeError):
        service.install(
            launch_agents=tmp_path / "LaunchAgents",
            home=agent_home,
            agent_dir=tmp_path / "agent",
            program_args=["/opt/bin/uv", "run", "agent", "start"],
            claude_path=None,
            uid=UID,
            run=FakeRun({"bootstrap": 1, "load": 1}),
        )


def test_fr_agt_1_claude_dir_comes_first_so_an_older_claude_cannot_shadow_it(
    agent_home: Path, tmp_path: Path
) -> None:
    # Live 12-17: uv in /opt/homebrew/bin, which also holds an old npm `claude`;
    # the working one is in ~/.local/bin. launchd must find the one `pair` found.
    d = service.build_plist(
        agent_home,
        tmp_path / "agent",
        service.program_args("/opt/homebrew/bin/uv"),
        "/Users/x/.local/bin/claude",
    )
    env = d["EnvironmentVariables"]
    assert isinstance(env, dict)
    dirs = env["PATH"].split(":")
    assert dirs.index("/Users/x/.local/bin") < dirs.index("/opt/homebrew/bin")
