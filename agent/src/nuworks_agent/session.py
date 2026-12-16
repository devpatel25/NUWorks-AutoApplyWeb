"""FR-AGT-2: NUworks login in a visible browser, plus a headless session check.

The student completes SSO and Duo in a headed Chromium; the agent never sees a
password. Only the resulting storage state (session cookies) is saved, mode 0600,
under the agent config dir. It never leaves the laptop.

One-time browser install: `cd agent && uv run playwright install chromium`.
"""

import json
import os
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal, Protocol
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

HOST = "northeastern-csm.symplicity.com"
SEARCH_URL = f"https://{HOST}/students/app/jobs/search"
PROBE_URL = f"https://{HOST}/api/v2/auth/current-user"
PROBE_HEADERS = {"x-requested-system-user": "students"}
STATE_FILENAME = "nuworks_storage_state.json"
_SSO_HOST = "login.microsoftonline.com"


class SessionExpired(Exception):
    """The NUworks session is dead; the student must run `agent login` again.

    `uploaded_ids` / `deleted_ids` hold NUworks documents already changed when it hit,
    so the caller can still record them (a cap-reset delete must not be forgotten).
    """

    uploaded_ids: tuple[str, ...] = ()
    deleted_ids: tuple[str, ...] = ()


class Browser(Protocol):
    def new_context(self, **kwargs: Any) -> Any: ...
    def close(self) -> None: ...


Launch = Callable[[bool], Browser]


def config_dir() -> Path:
    override = os.environ.get("NUWORKS_AGENT_HOME")
    return Path(override) if override else Path.home() / ".config" / "nuworks-agent"


def state_path() -> Path:
    return config_dir() / STATE_FILENAME


def is_login_url(url: str) -> bool:
    # Exact hostname match: a suffix like `HOST.evil.example` must not count.
    parts = urlsplit(url)
    if parts.hostname == _SSO_HOST:
        return True
    return parts.hostname == HOST and (
        parts.path.startswith("/login") or parts.path == "/logout.php"
    )


class _OwnedBrowser:
    """Chromium that also stops its Playwright driver on close."""

    def __init__(self, headless: bool) -> None:
        self._pw = sync_playwright().start()
        try:
            self._browser = self._pw.chromium.launch(headless=headless)
        except BaseException:
            self._pw.stop()
            raise

    def new_context(self, **kwargs: Any) -> Any:
        return self._browser.new_context(**kwargs)

    def close(self) -> None:
        try:
            self._browser.close()
        finally:
            self._pw.stop()


@contextmanager
def _browser(launch: Launch | None, headless: bool) -> Iterator[Browser]:
    browser = (launch or _OwnedBrowser)(headless)
    try:
        yield browser
    finally:
        browser.close()


def _probe(ctx: Any) -> Any:
    # The body holds PII (name, email): callers read status, url and `login` only.
    return ctx.request.get(PROBE_URL, headers=PROBE_HEADERS)


def _logged_in(resp: Any) -> bool:
    """200 with `login` true. A 200 with `login` false or missing is not live."""
    if resp.status != 200 or is_login_url(resp.url):
        return False
    try:
        body = resp.json()
    except ValueError:  # an HTML page, not the API
        return False
    return isinstance(body, dict) and body.get("login") is True


NUWORKS_STATE_FILE = "nuworks_session.json"


def nuworks_state() -> str:
    """Last NUworks session state any loop observed ("ok" | "expired"); "ok" if unknown."""
    try:
        v = json.loads((config_dir() / NUWORKS_STATE_FILE).read_text())["state"]
    except (OSError, ValueError, KeyError, TypeError):
        return "ok"
    return v if v in ("ok", "expired") else "ok"


def record_nuworks_state(state: str) -> None:
    """Shared by `agent run` and `agent work` so neither hides the other's expiry."""
    write_private_json(NUWORKS_STATE_FILE, {"state": state})


def write_private_json(name: str, data: object) -> None:
    """Write `data` under the config dir: dir 0700, file 0600. Never leaves the laptop."""
    d = config_dir()
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(d, 0o700)  # umask or an older dir can leave it looser
    payload = json.dumps(data)  # serialise first: a failure must not touch the old file
    tmp = d / f".{name}.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w") as f:
            os.fchmod(fd, 0o600)  # tighten a pre-existing looser temp file
            f.write(payload)
        os.replace(
            tmp, d / name
        )  # atomic: a crash leaves the old file, never a torn one
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def login(
    *,
    launch: Launch | None = None,
    timeout_s: float = 300,
    poll_s: float = 2,
    sleep: Callable[[float], object] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> None:
    """Open NUworks headed, wait for the student to finish SSO, save the session.

    Raises TimeoutError (and writes nothing) if login does not finish in time.
    """
    with _browser(launch, headless=False) as browser:
        ctx = browser.new_context()
        # Never /students/app/home (auto-opens writing modals), /logout.php or keep-alive.
        ctx.new_page().goto(SEARCH_URL)
        deadline = clock() + timeout_s
        while clock() < deadline:  # never start a probe after the deadline
            if _logged_in(_probe(ctx)):
                write_private_json(STATE_FILENAME, ctx.storage_state())
                record_nuworks_state("ok")  # a fresh login ends any stored expiry
                return
            sleep(min(poll_s, max(0.0, deadline - clock())))
        raise TimeoutError("NUworks login timed out")


def check_session(*, launch: Launch | None = None) -> Literal["ok", "expired"]:
    """One headless probe with the saved state. Unexpected statuses raise."""
    path = state_path()
    if not path.exists():
        return "expired"
    with _browser(launch, headless=True) as browser:
        resp = _probe(browser.new_context(storage_state=str(path)))
        # The request API follows redirects, so a dead session lands on a login URL.
        if is_login_url(resp.url) or resp.status in (401, 403):
            return "expired"
        if resp.status == 200:
            return "ok" if _logged_in(resp) else "expired"
        raise RuntimeError(f"NUworks session probe returned {resp.status}")


@contextmanager
def saved_page(*, launch: Launch | None = None) -> Iterator[Any]:
    """A headless page logged in with the saved session (one browser, one context)."""
    with _browser(launch, headless=True) as browser:
        yield browser.new_context(storage_state=str(state_path())).new_page()
