"""FR-AGT-2: the web's "Log in to NUworks" request opens the visible login, max 10 min.

The work loop calls this only when /work says `login_requested` is true, so the agent
never pops a window on its own. Fakes in tests: no browser, no NUworks.
"""

import json
import time
from collections.abc import Callable
from contextlib import suppress
from pathlib import Path
from typing import Any, Literal

LOGIN_TIMEOUT_S = 600  # 10 minutes for SSO + Duo


def handle_login_request(
    *,
    close_page: Callable[[], object],
    reopen_page: Callable[[], object],
    login: Callable[..., object],
    record_nuworks_state: Callable[[str], object],
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], object] = time.sleep,
) -> Literal["ok", "expired"]:
    """Close the headless page, run the visible login, reopen the page.

    `login` is `session.login`: it saves the session and records "ok" itself, and
    closes its window on every exit. A timeout or a window the student closed is
    "expired", never a crash. The headless page is reopened either way so the work
    loop keeps a page; with an expired session it raises SessionExpired as before.
    """
    close_page()
    try:
        login(timeout_s=LOGIN_TIMEOUT_S, clock=clock, sleep=sleep)
    except Exception:  # noqa: BLE001 - TimeoutError or a closed window; A09: no text
        with suppress(OSError):  # the heartbeat still carries "expired"
            record_nuworks_state("expired")
        return "expired"
    finally:
        reopen_page()
    return "ok"


def reload_session(new_page: Callable[[], Any], state_file: Path) -> None:
    """Load the freshly saved session cookies into the running headless browser.

    `new_page` is `PlaywrightNuworks.new_page` (same context). A missing or torn
    state file is ignored: the next NUworks call then raises SessionExpired.
    """
    try:
        cookies = json.loads(state_file.read_text())["cookies"]
    except (OSError, ValueError, KeyError, TypeError):
        return
    page = new_page()
    try:
        page.context.add_cookies(cookies)
    finally:
        page.close()
