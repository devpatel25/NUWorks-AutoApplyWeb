"""FR-APR-4, FR-APR-8, FR-AGT-8: poll /work and drive tailor (D6) and submit (D7).

Pure orchestration: `tailor` and `submit` are injected, so tests use fakes. Applications
are handled one at a time, in the order the app returns them (one NUworks session).
"""

import random
import sys
import time
from collections.abc import Callable
from typing import Any, Literal, Protocol

from nuworks_agent import api
from nuworks_agent.login_request import is_newer
from nuworks_agent.resume import ClaudeUnavailable, FabricationBlocked, InvalidOutput
from nuworks_agent.session import SessionExpired
from nuworks_agent.submit import NuworksError, SubmitResult

POLL_S = 30  # FR-APR-4: poll every 30-60s (jitter below)
_JITTER = 1.0

App = dict[str, Any]


class WorkClient(Protocol):
    def work(self) -> dict[str, Any]: ...
    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None: ...
    def record_uploads(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None: ...
    def heartbeat(
        self, *, last_scrape_at: str | None, nuworks_session: str
    ) -> None: ...


MAX_SUBMIT_TRIES = 3


def _has(carry: list[App], app: App) -> bool:
    return any(a is app for a in carry)  # identity: two equal dicts are not one app


def _drop(carry: list[App], app: App) -> None:
    carry[:] = [a for a in carry if a is not app]


def _flush(client: WorkClient, app: App) -> bool:
    """Send the app's pending reports in order. False = try again next poll."""
    steps: list[tuple[Any, ...]] = app["_pending"]
    while steps:
        kind, *args = steps[0]
        try:
            if kind == "uploads":
                client.record_uploads(app["id"], *args)
            else:
                client.report_status(app["id"], *args)
        except api.Unauthorized:
            raise
        except api.Conflict:
            steps.clear()  # the app refuses this move; retrying can never help
            return True
        except api.ApiError:
            return False
        steps.pop(0)
    return True


def _report(
    client: WorkClient, carry: list[App], app: App, *steps: tuple[Any, ...]
) -> None:
    """Report now; if the app is down, keep the report in `carry` (work is already done)."""
    app["_pending"] = list(steps)
    if not _flush(client, app) and not _has(carry, app):
        carry.append(app)


def _tailor(
    client: WorkClient, carry: list[App], tailor: Callable[[App], None], app: App
) -> None:
    for attempt in (1, 2):
        try:
            tailor(app)
        except InvalidOutput:
            if attempt == 1:  # one quiet retry (FR-APR-8)
                continue
            reason = "Claude returned an unusable document twice"
        except FabricationBlocked:  # never retried: the claim is not in the profile
            reason = "a generated document claimed something not in your profile"
        except ClaudeUnavailable:
            reason = "Claude Code is not available on this laptop"
        except api.Unauthorized:
            raise  # revoked token: the student must pair again
        except (NuworksError, api.ApiError):
            if attempt == 1:
                continue
            reason = "could not prepare documents"  # A09: never echo exception text
        except SessionExpired:
            raise  # not the app's fault: the caller waits for a login
        except Exception:  # noqa: BLE001 - A09: never echo the text
            reason = "the agent hit an unexpected error while preparing documents"
        else:
            _report(client, carry, app, ("status", "pending_approval", None))
            return
        _report(client, carry, app, ("status", "failed", reason))
        return


def _submit(
    client: WorkClient,
    carry: list[App],
    submit: Callable[[App], SubmitResult],
    app: App,
    *,
    resumed: bool,
) -> None:
    if not resumed:  # a resumed app is already `submitting` on the server
        try:
            client.report_status(app["id"], "submitting")
        except api.Conflict:
            return  # the app moved on (retried or expired): nothing to submit
        except api.Unauthorized:
            raise
        except api.ApiError:
            return  # not marked `submitting`, so not submitted; D10 recovery covers a
            # report that reached the server but raised here
    app.pop("_resubmit", None)
    try:
        res = submit(app)  # SessionExpired propagates: the caller waits for a login
    except (api.Unauthorized, SessionExpired):
        raise
    except api.ApiError:
        # The injected submit talks to the app (PDF, tracked uploads). The app is
        # `submitting` on the server and /work will not list it: carry it for a
        # resubmit. Safe: submit_application checks the NUworks applied flag first.
        app["_tries"] = app.get("_tries", 0) + 1
        if app["_tries"] >= MAX_SUBMIT_TRIES:
            _report(
                client,
                carry,
                app,
                ("status", "failed", "the agent could not reach the app to submit"),
            )
            return
        app["_resubmit"] = True
        if not _has(carry, app):
            carry.append(app)
        return
    except Exception as e:  # noqa: BLE001 - A09: never echo the text
        failed_steps: list[tuple[Any, ...]] = []
        up = tuple(getattr(e, "uploaded_ids", ()))
        dele = tuple(getattr(e, "deleted_ids", ()))
        if up or dele:  # NUworks changed before it blew up
            failed_steps.append(("uploads", up, dele))
        failed_steps.append(
            ("status", "failed", "the agent hit an unexpected error while submitting")
        )
        _report(client, carry, app, *failed_steps)
        return
    steps: list[tuple[Any, ...]] = []
    if res.uploaded_ids or res.deleted_ids:  # also when failed: NUworks changed
        steps.append(("uploads", res.uploaded_ids, res.deleted_ids))
    steps.append(("status", res.status, res.failure_reason))
    _report(client, carry, app, *steps)


def _valid(a: object) -> bool:
    return (
        isinstance(a, dict)
        and isinstance(a.get("id"), str)
        and a.get("status") in ("tailoring", "approved")
    )


def work_once(
    client: WorkClient,
    *,
    tailor: Callable[[App], None],
    submit: Callable[[App], SubmitResult],
    interrupted: list[App] | None = None,
    on_login_request: Callable[[str], str | None] | None = None,
    work: dict[str, Any] | None = None,
) -> Literal["ok", "session_expired"]:
    """One pass. `interrupted` (the carry) holds apps the server no longer lists:
    submits cut short by an expired session, and finished work whose report failed.

    The agent may not move `submitting` back to `approved`, and /work lists only
    `tailoring` and `approved`, so these are kept here and finished first. A restart
    loses the carry itself: ReportingClient keeps unsent submit-phase reports on disk
    (replayed at startup) and `recover_stuck` settles apps left `submitting`.

    FR-AGT-2: when /work carries a `login_requested_at` string, `on_login_request(ts)`
    decides (newer than the last handled?) and runs the visible login before any
    work; it returns None when it skipped, "expired" pauses submits this pass.
    `work` is a /work answer the caller already fetched.
    """
    carry = interrupted if interrupted is not None else []
    carried = {a["id"] for a in carry}
    work = work if work is not None else client.work()
    expired = False
    ts = work.get("login_requested_at")
    if on_login_request is not None and isinstance(ts, str):
        expired = on_login_request(ts) not in (None, "ok")
    queue = [(a, True) for a in carry] + [
        (a, False) for a in work["applications"] if _valid(a) and a["id"] not in carried
    ]
    for app, resumed in queue:
        if app.get("_pending"):  # work done, only the report is outstanding
            if _flush(client, app):
                _drop(carry, app)
            continue
        if app["status"] == "tailoring":
            try:
                _tailor(client, carry, tailor, app)
            except SessionExpired:
                expired = True  # the app stays `tailoring` and is listed again
        elif app["status"] == "approved":
            if expired:
                continue  # one NUworks session: wait for the login (stays carried)
            try:
                _submit(client, carry, submit, app, resumed=resumed)
            except SessionExpired as e:
                if (
                    e.uploaded_ids or e.deleted_ids
                ):  # best effort; wire keeps them locally too
                    try:
                        client.record_uploads(app["id"], e.uploaded_ids, e.deleted_ids)
                    except api.Unauthorized:
                        raise
                    except api.ApiError:
                        pass
                if not _has(carry, app):
                    carry.append(app)
                expired = True
                continue
        if not app.get("_pending") and not app.get("_resubmit"):
            _drop(carry, app)
    return "session_expired" if expired else "ok"


def work_session(
    client: WorkClient,
    *,
    tailor: Callable[[App], None],
    submit: Callable[[App], SubmitResult],
    sleep: Callable[[float], None] = time.sleep,
    stop: Callable[[], bool] = lambda: False,
    rng: random.Random | None = None,
    last_scrape_at: Callable[[], str | None] = lambda: None,
    nuworks_state: Callable[[], str] = lambda: "ok",
    record_nuworks_state: Callable[[str], object] = lambda _: None,
    login_requested_handler: Callable[[], str] | None = None,
    handled_login_at: Callable[[], str | None] = lambda: None,
    record_handled_login_at: Callable[[str], object] = lambda _: None,
) -> None:
    """Poll until `stop()`. A blip in the app must not end a long-running agent.

    FR-AGT-6: a heartbeat before each pass, and another after it only when the pass
    did work (a long `claude -p` or submit pass would otherwise go silent for
    minutes). An idle pass sends exactly one, so beats are never closer than POLL_S
    and don't flood agent_events. The session state sent is the last one any loop
    observed (shared file), changed only by this pass touching NUworks: expiry ->
    "expired", a finished tailor/submit -> "ok". An idle pass never reports "ok"
    over `agent run`'s "expired". A failed heartbeat or an unwritable state file
    never stops the loop.

    FR-AGT-2: `login_requested_handler` (see login_request.handle_login_request)
    runs only for a /work `login_requested_at` newer than the last handled one
    (kept via `handled_login_at` / `record_handled_login_at`), which is recorded when
    the attempt ends, so a timeout never reopens the window every poll. "expired" is
    heartbeated just before the window opens; the result is heartbeated after ("ok"
    lets the server clear the request). /work is read before the pre-pass heartbeat
    so a fresh request is seen before an "ok" beat could clear it.
    """
    rng = rng or random.Random()
    carry: list[App] = []
    touched = False

    def mark(fn: Callable[[App], Any]) -> Callable[[App], Any]:
        def run(a: App) -> Any:
            nonlocal touched
            out = fn(a)
            touched = True  # returned without SessionExpired: NUworks answered
            return out

        return run

    def beat(state: str) -> None:
        try:
            client.heartbeat(last_scrape_at=last_scrape_at(), nuworks_session=state)
        except api.Unauthorized:
            raise
        except api.ApiError:
            pass  # a lost heartbeat must not skip the pass

    login_result: str | None = None

    handled = handled_login_at()

    def login(ts: str) -> str | None:
        nonlocal login_result, handled
        assert login_requested_handler is not None
        if not is_newer(ts, handled):
            return None
        beat("expired")  # the web shows "log in" only while the agent says expired
        login_result = login_requested_handler()
        handled = ts
        try:
            record_handled_login_at(ts)
        except OSError as e:  # in memory it still holds for this run
            print(f"login state not saved ({type(e).__name__})", file=sys.stderr)
        return login_result

    while not stop():
        touched = False
        login_result = None
        try:
            before = nuworks_state()  # read once per pass
            try:
                work = client.work()  # before any beat: see a fresh request first
            except api.ApiError:
                beat(before)
                raise
            beat(before)
            res = work_once(
                client,
                tailor=mark(tailor),
                submit=mark(submit),
                interrupted=carry,
                work=work,
                on_login_request=login if login_requested_handler else None,
            )
            state = login_result or before
            if res != "ok":
                state = "expired"
            elif touched:
                state = "ok"
            changed = state != before
            if changed:
                try:
                    record_nuworks_state(state)
                except OSError as e:  # the beat still carries the state
                    print(f"state file not saved ({type(e).__name__})", file=sys.stderr)
            if changed or touched or login_result:
                beat(state)
        except api.Unauthorized:
            raise  # revoked token: the student must pair again
        except api.ApiError:
            pass  # try again next poll
        sleep(POLL_S * rng.uniform(1, 1 + _JITTER))
