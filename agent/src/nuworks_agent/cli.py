"""`agent` command line. FR-AGT-1: `pair`, `run`. FR-AGT-2: `login`. FR-AGT-5: `work`."""

import argparse
import importlib
import os
import random
import re
import secrets
import signal
import sys
import threading
import time
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime
from pathlib import Path
from typing import Any

from nuworks_agent import api, service, session
from nuworks_agent.check import nuworks_check
from nuworks_agent.login_request import (
    handle_login_request,
    handled_login_at,
    record_handled_login_at,
    reload_session,
)
from nuworks_agent.resume import (
    ClaudeUnavailable,
    check_claude,
    claude_cli,
    generate_resume,
)
from nuworks_agent.runner import last_scrape_at, run_once, run_session, summary
from nuworks_agent.scrape import TransientScrapeError, playwright_fetch_page
from nuworks_agent.session import SessionExpired
from nuworks_agent.start import make_on_login_request, start_session
from nuworks_agent.wire import (
    ENV_ANON,
    ENV_URL,
    DryRunClient,
    DryRunState,
    LocalState,
    ReportingClient,
    StorageUploader,
    make_submit,
    make_tailor,
    pdf_renderer,
    recover_stuck,
    replay_unsent,
)
from nuworks_agent.work import App, work_once, work_session

_PAIR_AGAIN = "Run `agent pair <code>` with a new code from the web app."


def _login() -> int:
    try:
        session.login()
    except TimeoutError:
        print("Timed out waiting for NUworks login; no session saved.", file=sys.stderr)
        return 1
    print("Logged in to NUworks; session saved.")
    return 0


def _pair(args: argparse.Namespace) -> int:
    if not args.api_url:
        print("Pass --api-url (or set NUWORKS_AGENT_API_URL).", file=sys.stderr)
        return 1
    try:
        api.pair(args.api_url, args.code, args.device_name)
    except (api.ApiError, ValueError) as e:
        print(f"Pairing failed: {e}", file=sys.stderr)
        return 1
    print("Paired. The device token is stored on this laptop only.")
    if args.no_service:
        return 0
    if not service.is_macos():
        print("Background job skipped: it needs macOS (launchd).")
        return 0
    try:
        login_rc = _login()
    except TimeoutError:
        login_rc = 1
    if login_rc != 0:
        print("NUworks login did not finish; run `agent login` later.", file=sys.stderr)
    try:
        service.install_default()
    except (OSError, RuntimeError) as e:
        print(f"Could not install the background job: {e}", file=sys.stderr)
        return 1
    print("Background job installed (edu.nuworks.agent).")
    return 0


def _uninstall(args: argparse.Namespace) -> int:
    if not service.is_macos():
        print("No background job: it needs macOS (launchd).")
        return 0
    removed = service.uninstall_default()
    print("Background job removed." if removed else "Background job was not installed.")
    return 0


def _status(args: argparse.Namespace) -> int:
    if not service.is_macos():
        print("Background job needs macOS (launchd).")
        print(f"paired: {'yes' if api.load_device() else 'no'}")
        return 0
    st = service.status_default()
    last = (
        "never"
        if st.last_log_time is None
        else time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.last_log_time))
    )
    print(f"service: {'loaded' if st.loaded else 'not loaded'}")
    print(f"paired: {'yes' if st.paired else 'no'}")
    print(f"last log: {last}")
    return 0


def _run(args: argparse.Namespace) -> int:
    device = api.load_device()
    if device is None:
        print(f"Not paired. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    try:
        result = run_session(api.ApiClient(device), once=args.once)
    except api.Unauthorized:
        print(f"This device was revoked or is unknown. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    except (api.ApiError, TransientScrapeError) as e:
        print(f"Run failed: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Stopped.")
        return 0
    print(summary(result))
    return 1 if result.status == "session_expired" else 0


class AdapterMissing(RuntimeError): ...


def open_nuworks(
    dry_run: bool = False,
) -> AbstractContextManager[Any]:  # pragma: no cover - playwright_nuworks adapter
    """The real Playwright `Nuworks` adapter (D9). Imported late so the agent still
    starts (pair, run) in a build without it."""
    try:
        mod = importlib.import_module("nuworks_agent.playwright_nuworks")
    except ImportError:
        raise AdapterMissing("this build has no NUworks browser adapter yet") from None
    return mod.open_nuworks(dry_run=dry_run)  # type: ignore[no-any-return]


def _supabase_settings(device: api.DeviceConfig) -> tuple[str | None, str | None]:
    # Env wins when non-empty; else the values pair saved in device.json.
    return (
        os.environ.get(ENV_URL) or device.supabase_url,
        os.environ.get(ENV_ANON) or device.supabase_anon_key,
    )


def _preflight() -> tuple[api.DeviceConfig, str, str] | None:
    """Paired device, the project's public URL and anon key, and a working `claude -p`.
    Prints why and returns None when any is missing."""
    device = api.load_device()
    if device is None:
        print(f"Not paired. {_PAIR_AGAIN}", file=sys.stderr)
        return None
    url, anon = _supabase_settings(device)
    if not url or not anon:
        print(
            f"Set {ENV_URL} and {ENV_ANON} (the project's public URL and anon key).",
            file=sys.stderr,
        )
        return None
    try:
        check_claude()  # FR-AGT-7
    except ClaudeUnavailable as e:
        print(f"Claude Code is not ready: {e}", file=sys.stderr)
        return None
    return device, url, anon


def _real_tailor(
    app_client: Any, nw: Any, render: Any, uploader: Any
) -> Callable[[App], None]:
    def generate(
        profile: Any, projects: Any, job: Any, note: str | None
    ) -> dict[str, Any]:
        return generate_resume(profile, projects, job, claude_cli, note)

    return make_tailor(
        client=app_client, nw=nw, generate=generate, render=render, uploader=uploader
    )


def _work(args: argparse.Namespace) -> int:
    pre = _preflight()
    if pre is None:
        return 1
    device, url, anon = pre
    dry = args.dry_run
    state = DryRunState() if dry else LocalState()
    app_client = api.ApiClient(device)
    # --dry-run reads from the app but never writes to it (no status, uploads or documents).
    client: Any = (
        DryRunClient(app_client) if dry else ReportingClient(app_client, state)
    )
    try:
        uploader = StorageUploader(app_client, url, anon)
        with (
            open_nuworks(dry_run=dry) as nw,
            pdf_renderer(nw.new_page, nw.bring_to_front) as render,
        ):
            if dry:
                print("[dry run] skipping recovery and tailoring; nothing is reported.")
                tailor: Any = lambda app: print(
                    f"[dry run] would tailor {app['id'][:8]}"
                )
            else:
                replay_unsent(client, state)
                recover_stuck(client, nw, state)
                tailor = _real_tailor(app_client, nw, render, uploader)
            submit = make_submit(nw=nw, state=state, render=render)
            if args.once:
                if work_once(client, tailor=tailor, submit=submit) == "session_expired":
                    print(
                        "NUworks session expired. Run `agent login`.", file=sys.stderr
                    )
                    return 1
            else:
                work_session(
                    client,
                    tailor=tailor,
                    submit=submit,
                    last_scrape_at=last_scrape_at,
                    nuworks_state=session.nuworks_state,
                    record_nuworks_state=session.record_nuworks_state,
                    # FR-AGT-2: only when the web asks. The headless browser
                    # stays open but idle during the login; its cookies are
                    # refreshed afterwards.
                    handled_login_at=handled_login_at,
                    record_handled_login_at=record_handled_login_at,
                    login_requested_handler=lambda: handle_login_request(
                        close_page=lambda: None,
                        reopen_page=lambda: reload_session(
                            nw.new_page, session.state_path()
                        ),
                        login=session.login,
                        record_nuworks_state=session.record_nuworks_state,
                    ),
                )
    except api.Unauthorized:
        print(f"This device was revoked or is unknown. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    except SessionExpired:
        print("NUworks session expired. Run `agent login`.", file=sys.stderr)
        return 1
    except (api.ApiError, ValueError) as e:
        print(f"Work failed: {e}", file=sys.stderr)
        return 1
    except AdapterMissing as e:
        print(f"Cannot start: {e}.", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Stopped.")
    return 0


def _start(args: argparse.Namespace) -> int:
    """FR-AGT-8: work and scrape in one process, one NUworks browser."""
    pre = _preflight()
    if pre is None:
        return 1
    device, url, anon = pre
    dry = args.dry_run
    state = DryRunState() if dry else LocalState()
    app_client = api.ApiClient(device)
    client: Any = (
        DryRunClient(app_client) if dry else ReportingClient(app_client, state)
    )
    stop = threading.Event()
    prev = {
        sig: signal.signal(sig, lambda *_: stop.set())
        for sig in (signal.SIGTERM, signal.SIGINT)
    }
    rng = random.Random()
    carry: list[App] = []

    def interruptible_sleep(seconds: float) -> None:
        stop.wait(seconds)  # a stop signal wakes it at once

    try:
        uploader = StorageUploader(app_client, url, anon)
        with (
            open_nuworks(dry_run=dry) as nw,
            pdf_renderer(nw.new_page, nw.bring_to_front) as render,
        ):
            if dry:
                print("[dry run] skipping recovery, tailoring and scraping.")
                tailor: Any = lambda app: print(
                    f"[dry run] would tailor {app['id'][:8]}"
                )
            else:
                replay_unsent(client, state)
                recover_stuck(client, nw, state)
                tailor = _real_tailor(app_client, nw, render, uploader)
            submit = make_submit(nw=nw, state=state, render=render)

            def beat(state: str) -> None:
                try:
                    client.heartbeat(
                        last_scrape_at=last_scrape_at(), nuworks_session=state
                    )
                except api.Unauthorized:
                    raise
                except api.ApiError:
                    pass  # a lost heartbeat must not skip the pass

            on_login_request = make_on_login_request(
                handler=lambda: handle_login_request(
                    close_page=lambda: None,
                    reopen_page=lambda: reload_session(
                        nw.new_page, session.state_path()
                    ),
                    login=session.login,
                    record_nuworks_state=session.record_nuworks_state,
                ),
                beat=beat,
                handled_at=handled_login_at,
                record_handled=record_handled_login_at,
            )

            def scrape_pass() -> str:
                if dry:
                    return "ok"  # a scrape uploads jobs: never in a dry run
                page = nw.new_page()  # a tab in the same browser, not a second one
                try:
                    res = run_once(
                        app_client,
                        fetch_page=playwright_fetch_page(page),
                        check_session=lambda: "ok",  # the open browser is the session
                        now=datetime.now().astimezone(),
                        sleep=time.sleep,
                        rng=rng,
                    )
                finally:
                    page.close()
                return str(getattr(res, "status", "ok"))

            start_session(
                app_client,
                work_pass=lambda: work_once(
                    client,
                    tailor=tailor,
                    submit=submit,
                    interrupted=carry,
                    on_login_request=on_login_request,  # FR-AGT-2, as in `work`
                ),
                scrape_pass=scrape_pass,
                sleep=interruptible_sleep,
                stop=stop.is_set,
                rng=rng,
                clock=time.monotonic,
                record_nuworks_state=session.record_nuworks_state,
                heartbeat=lambda: client.heartbeat(
                    last_scrape_at=last_scrape_at(),
                    nuworks_session=session.nuworks_state(),
                ),
            )
    except api.Unauthorized:
        print(f"This device was revoked or is unknown. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    except AdapterMissing as e:
        print(f"Cannot start: {e}.", file=sys.stderr)
        return 1
    finally:
        for sig, old in prev.items():
            signal.signal(sig, old)
    return 0


def _check(args: argparse.Namespace) -> int:
    """Local live smoke: NUworks only, always dry run, never touches the app."""
    if not re.fullmatch(r"[0-9a-f]{32}", args.job_id):
        print("job id must be the 32-character hex NUworks id.", file=sys.stderr)
        return 1
    state = LocalState()
    try:
        with open_nuworks(dry_run=True) as nw:
            return nuworks_check(
                nw,
                args.job_id,
                pdf=Path(args.pdf) if args.pdf else None,
                label=args.label or f"Resume check {secrets.token_hex(3)}",
                tracked=state.tracked(),
                record=lambda ids: (
                    state.add_uploaded("nuworks-check", ids) if ids else None
                ),
            )
    except SessionExpired:
        print("NUworks session expired. Run `agent login`.", file=sys.stderr)
        return 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="agent")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("login", help="log in to NUworks in a visible browser")
    p = sub.add_parser("pair", help="pair this laptop with your account")
    p.add_argument("code", help="8-character one-time code from the web app")
    p.add_argument("--api-url", default=os.environ.get("NUWORKS_AGENT_API_URL"))
    p.add_argument("--device-name", default="My laptop")
    p.add_argument(
        "--no-service", action="store_true", help="skip NUworks login and launchd job"
    )
    sub.add_parser("uninstall", help="remove the background launchd job")
    sub.add_parser("status", help="show background job state")
    r = sub.add_parser("run", help="check NUworks and upload new matches")
    r.add_argument("--once", action="store_true", help="one pass, then exit")
    w = sub.add_parser("work", help="tailor and submit applications you approved")
    w.add_argument("--once", action="store_true", help="one pass, then exit")
    w.add_argument(
        "--dry-run",
        action="store_true",
        help="go through the NUworks steps without the final submit",
    )
    st = sub.add_parser("start", help="work and scrape in one process (one browser)")
    st.add_argument(
        "--dry-run",
        action="store_true",
        help="go through the NUworks steps without the final submit; no scraping",
    )
    c = sub.add_parser(
        "nuworks-check",
        help="local dry-run smoke of one posting on NUworks (no app calls, nothing sent)",
    )
    c.add_argument("job_id", help="32-character hex NUworks job id")
    c.add_argument("--pdf", help="also upload this PDF as a new resume, then cancel")
    c.add_argument(
        "--label",
        default=None,
        help="label for the upload (default: Resume check <random>)",
    )
    args = parser.parse_args(argv)
    return {
        "login": lambda a: _login(),
        "pair": _pair,
        "uninstall": _uninstall,
        "status": _status,
        "run": _run,
        "work": _work,
        "start": _start,
        "nuworks-check": _check,
    }[args.command](args)
