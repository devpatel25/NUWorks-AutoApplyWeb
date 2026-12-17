"""FR-AGT-1: macOS launchd job that keeps `agent start` running in the background."""

import os
import plistlib
import shutil
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from nuworks_agent import api, session

LABEL = "edu.nuworks.agent"
Run = Callable[[list[str]], int]


def _launchctl(cmd: list[str]) -> int:  # pragma: no cover - real launchctl
    return subprocess.run(cmd, capture_output=True, check=False).returncode


def is_macos() -> bool:
    return sys.platform == "darwin"


def launch_agents_dir() -> Path:
    return Path.home() / "Library" / "LaunchAgents"


def program_args(uv: str) -> list[str]:
    return [uv, "run", "agent", "start"]


def build_plist(
    home: Path, agent_dir: Path, args: list[str], claude_path: str | None
) -> dict[str, object]:
    # Only the home dir and PATH: no tokens, keys or URLs (those live in device.json).
    # claude's dir first: the uv dir (e.g. /opt/homebrew/bin) may hold an older claude.
    dirs = [os.path.dirname(claude_path)] if claude_path else []
    dirs.append(os.path.dirname(args[0]))
    path = ":".join(dict.fromkeys([*dirs, "/usr/local/bin", "/usr/bin", "/bin"]))
    log = str(home / "logs" / "agent.log")
    return {
        "Label": LABEL,
        "ProgramArguments": args,
        "WorkingDirectory": str(agent_dir),
        "EnvironmentVariables": {"NUWORKS_AGENT_HOME": str(home), "PATH": path},
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 30,
        "StandardOutPath": log,
        "StandardErrorPath": log,
    }


def install(
    *,
    launch_agents: Path,
    home: Path,
    agent_dir: Path,
    program_args: list[str],
    claude_path: str | None,
    uid: int,
    run: Run,
) -> Path:
    (home / "logs").mkdir(parents=True, exist_ok=True)
    launch_agents.mkdir(parents=True, exist_ok=True)
    path = launch_agents / f"{LABEL}.plist"
    path.write_bytes(
        plistlib.dumps(
            build_plist(home.resolve(), agent_dir, program_args, claude_path)
        )
    )
    path.chmod(0o644)
    run(["launchctl", "bootout", f"gui/{uid}/{LABEL}"])  # fails when not loaded: fine
    if (
        run(["launchctl", "bootstrap", f"gui/{uid}", str(path)]) != 0
        and run(["launchctl", "load", "-w", str(path)]) != 0
    ):
        raise RuntimeError("launchctl could not load the background job")
    return path


def uninstall(*, launch_agents: Path, uid: int, run: Run) -> bool:
    """True when a plist was removed; the device token is never touched."""
    path = launch_agents / f"{LABEL}.plist"
    run(["launchctl", "bootout", f"gui/{uid}/{LABEL}"])
    existed = path.exists()
    path.unlink(missing_ok=True)
    return existed


@dataclass(frozen=True)
class Status:
    loaded: bool
    paired: bool
    last_log_time: int | None


def status(*, launch_agents: Path, home: Path, uid: int, run: Run) -> Status:
    loaded = run(["launchctl", "print", f"gui/{uid}/{LABEL}"]) == 0
    try:
        last: int | None = int((home / "logs" / "agent.log").stat().st_mtime)
    except OSError:
        last = None
    return Status(loaded, api.load_device() is not None, last)


def install_default() -> None:
    uv = shutil.which("uv")
    if uv is None:
        raise RuntimeError("`uv` not found on PATH; install it or use --no-service")
    install(
        launch_agents=launch_agents_dir(),
        home=session.config_dir(),
        agent_dir=Path(__file__).resolve().parents[2],
        program_args=program_args(uv),
        claude_path=shutil.which("claude"),
        uid=os.getuid(),
        run=_launchctl,
    )


def uninstall_default() -> bool:
    return uninstall(launch_agents=launch_agents_dir(), uid=os.getuid(), run=_launchctl)


def status_default() -> Status:
    return status(
        launch_agents=launch_agents_dir(),
        home=session.config_dir(),
        uid=os.getuid(),
        run=_launchctl,
    )
