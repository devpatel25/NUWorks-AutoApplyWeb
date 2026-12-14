"""FR-APR-4, FR-APR-8, FR-AGT-8: poll /work and drive tailor (D6) and submit (D7).

Pure orchestration: `tailor` and `submit` are injected, so tests use fakes. Applications
are handled one at a time, in the order the app returns them (one NUworks session).
"""

import random
import time
from collections.abc import Callable
from typing import Any, Literal, Protocol

from nuworks_agent import api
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


def _tailor(client: WorkClient, tailor: Callable[[App], None], app: App) -> None:
    app_id = app["id"]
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
        except (NuworksError, api.ApiError) as e:
            if attempt == 1:
                continue
            reason = f"could not prepare documents: {e}"
        else:
            client.report_status(app_id, "pending_approval")
            return
        client.report_status(app_id, "failed", reason)
        return


def _submit(
    client: WorkClient,
    submit: Callable[[App], SubmitResult],
    app: App,
    *,
    resumed: bool,
) -> None:
    app_id = app["id"]
    if not resumed:  # a resumed app is already `submitting` on the server
        client.report_status(app_id, "submitting")
    res = submit(app)  # SessionExpired propagates: the caller waits for a login
    if res.uploaded_ids or res.deleted_ids:  # also when failed: NUworks changed
        client.record_uploads(app_id, res.uploaded_ids, res.deleted_ids)
    client.report_status(app_id, res.status, res.failure_reason)


def work_once(
    client: WorkClient,
    *,
    tailor: Callable[[App], None],
    submit: Callable[[App], SubmitResult],
    interrupted: list[App] | None = None,
) -> Literal["ok", "session_expired"]:
    """One pass. `interrupted` carries apps whose submit hit an expired session.

    The agent may not move `submitting` back to `approved`, and /work lists only
    `tailoring` and `approved`, so an interrupted app is kept here and resumed first
    after the student logs in again. ponytail: lost if the agent restarts; the
    student then taps Retry on the failed/stuck card.
    """
    carry = interrupted if interrupted is not None else []
    queue = [(a, True) for a in carry] + [
        (a, False) for a in client.work()["applications"]
    ]
    for app, resumed in queue:
        if app["status"] == "tailoring":
            _tailor(client, tailor, app)
        elif app["status"] == "approved":
            try:
                _submit(client, submit, app, resumed=resumed)
            except SessionExpired:
                if app not in carry:
                    carry.append(app)
                return "session_expired"
            if app in carry:
                carry.remove(app)
    return "ok"


def work_session(
    client: WorkClient,
    *,
    tailor: Callable[[App], None],
    submit: Callable[[App], SubmitResult],
    sleep: Callable[[float], None] = time.sleep,
    stop: Callable[[], bool] = lambda: False,
    rng: random.Random | None = None,
) -> None:
    """Poll until `stop()`. A blip in the app must not end a long-running agent."""
    rng = rng or random.Random()
    carry: list[App] = []
    while not stop():
        try:
            if (
                work_once(client, tailor=tailor, submit=submit, interrupted=carry)
                != "ok"
            ):
                client.heartbeat(last_scrape_at=None, nuworks_session="expired")
        except api.Unauthorized:
            raise  # revoked token: the student must pair again
        except api.ApiError:
            pass  # try again next poll
        sleep(POLL_S * rng.uniform(1, 1 + _JITTER))
