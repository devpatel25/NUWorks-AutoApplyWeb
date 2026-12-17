"""FR-AGT-8, FR-AGT-1: `agent start`, one process that works and scrapes in turn.

Pure orchestration: the passes, clock, sleep and stop flag are injected, so tests use
fakes. One loop means one NUworks session. Work (tailor, submit) runs every cycle and
goes first; a scrape runs only once the configured check interval has passed.
"""

import random
import sys
from collections.abc import Callable
from typing import Any, Protocol

from nuworks_agent import api
from nuworks_agent.login_request import is_newer
from nuworks_agent.runner import next_delay_s
from nuworks_agent.scrape import TransientScrapeError
from nuworks_agent.session import SessionExpired
from nuworks_agent.work import _JITTER, POLL_S

FALLBACK_INTERVAL_S = 300.0  # the app is down too: try a scrape again in five minutes


class StartClient(Protocol):
    def config(self) -> dict[str, Any]: ...


def make_on_login_request(
    *,
    handler: Callable[[], str],
    beat: Callable[[str], object],
    handled_at: Callable[[], str | None],
    record_handled: Callable[[str], object],
) -> Callable[[str], str | None]:
    """FR-AGT-2: the `on_login_request` for work_once. Runs the visible login once per
    newer request (same rule as work_session); None when skipped."""
    handled = handled_at()

    def on_login_request(ts: str) -> str | None:
        nonlocal handled
        if not is_newer(ts, handled):
            return None
        beat("expired")  # the web shows "log in" only while the agent says expired
        result = handler()
        handled = ts
        try:
            record_handled(ts)
        except OSError as e:  # in memory it still holds for this run
            print(f"login state not saved ({type(e).__name__})", file=sys.stderr)
        return result

    return on_login_request


def _attempt(name: str, fn: Callable[[], object]) -> bool:
    """Run one pass. True = NUworks session expired. A blip never ends the loop."""
    try:
        return fn() == "session_expired"
    except SessionExpired:
        return True
    except api.Unauthorized:
        raise  # revoked token: the student must pair again
    except (api.ApiError, TransientScrapeError):
        print(f"{name} pass failed; retrying.", file=sys.stderr)  # A09: no exc text
    except Exception:  # noqa: BLE001 - A09: never echo the text
        print(f"{name} pass hit an unexpected error; retrying.", file=sys.stderr)
    return False


def _next_scrape_at(client: StartClient, now: float, rng: random.Random) -> float:
    try:
        return now + next_delay_s(client.config(), rng)
    except api.Unauthorized:
        raise
    except api.ApiError:
        return now + FALLBACK_INTERVAL_S


def start_session(
    client: StartClient,
    *,
    work_pass: Callable[[], object],
    scrape_pass: Callable[[], object],
    sleep: Callable[[float], None],
    stop: Callable[[], bool],
    rng: random.Random,
    clock: Callable[[], float],
    record_nuworks_state: Callable[[str], object],
    heartbeat: Callable[[], object] = lambda: None,
) -> None:
    next_scrape: float | None = None  # None: no scrape yet, so one is due
    was_expired = False
    while not stop():
        # FR-AGT-6: beat each cycle, so the app shows the agent online between scrapes.
        # ponytail: one beat before the passes, not work_session's extra beat after a
        # busy pass; add it if a long tailor makes the app flag the agent offline.
        _attempt("heartbeat", heartbeat)
        expired = _attempt("work", work_pass)
        if not expired and (next_scrape is None or clock() >= next_scrape):
            expired = _attempt("scrape", scrape_pass)
            next_scrape = _next_scrape_at(client, clock(), rng)  # also after a failure
        if expired:
            try:
                record_nuworks_state("expired")
            except OSError as e:  # the next heartbeat still carries the state
                print(f"state file not saved ({type(e).__name__})", file=sys.stderr)
        elif was_expired:  # re-logged in: say so now, not after the next full scrape
            try:
                record_nuworks_state("ok")
            except OSError as e:
                print(f"state file not saved ({type(e).__name__})", file=sys.stderr)
        was_expired = expired
        sleep(POLL_S * rng.uniform(1, 1 + _JITTER))
