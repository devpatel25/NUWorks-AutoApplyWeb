"""FR-AGT-5, FR-APR-4, FR-APR-6, FR-APR-8, FR-TLR-6: glue between the work loop and the real world.

Everything here takes its collaborators as arguments (app client, NUworks port, claude,
renderer, transport), so tests use fakes. Local state (tracked NUworks uploads and the
application currently being submitted) lives only on this laptop, 0600.
"""

import base64
import json
import os
import sys
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from typing import Any, Protocol

from nuworks_agent import api, session
from nuworks_agent.doc_cap import TrackedUpload
from nuworks_agent.resume import normalize_profile, render_pdf
from nuworks_agent.runner import _plain
from nuworks_agent.submit import (
    DocState,
    Nuworks,
    NuworksError,
    SubmitInput,
    SubmitResult,
    submit_application,
)

STATE_FILE = "work_state.json"
FINAL = ("submitted", "failed")
ENV_URL = "NUWORKS_AGENT_SUPABASE_URL"
ENV_ANON = "NUWORKS_AGENT_SUPABASE_ANON_KEY"

App = dict[str, Any]


class LocalState:
    """Reads the file on every call: tiny, and a crash never leaves a stale copy in memory."""

    def _load(self) -> dict[str, Any]:
        path = session.config_dir() / STATE_FILE
        try:
            raw = json.loads(path.read_text())
            return {
                "tracked": list(raw["tracked"]),
                "inflight": dict(raw["inflight"]),
                "unsent": list(raw.get("unsent", [])),  # older files lack it
            }
        except FileNotFoundError:
            return {"tracked": [], "inflight": {}, "unsent": []}
        except (ValueError, KeyError, TypeError):
            # Corrupt: do not read it as empty (that forgets the cap-reset uploads and any
            # application in flight). Keep it for the student and start clean.
            bak = path.with_name(STATE_FILE + ".bak")
            os.replace(path, bak)
            print(
                f"Warning: {STATE_FILE} was unreadable; moved to {bak.name}. "
                "Check NUworks for leftover documents.",
                file=sys.stderr,
            )
            return {"tracked": [], "inflight": {}, "unsent": []}

    def _save(self, data: dict[str, Any]) -> None:
        session.write_private_json(STATE_FILE, data)

    def tracked(self) -> list[TrackedUpload]:
        return [
            TrackedUpload(
                t["id"], t.get("application_id"), bool(t.get("is_transcript"))
            )
            for t in self._load()["tracked"]
        ]

    def add_uploaded(self, app_id: str, ids: tuple[str, ...]) -> None:
        self.apply(app_id, ids, ())

    def apply(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None:
        d = self._load()
        d["tracked"] = [t for t in d["tracked"] if t["id"] not in deleted] + [
            {"id": i, "application_id": app_id, "is_transcript": False}
            for i in uploaded
        ]
        self._save(d)

    def inflight(self) -> dict[str, str]:
        return dict(self._load()["inflight"])

    def set_inflight(self, app_id: str, job_id: str) -> None:
        d = self._load()
        d["inflight"][app_id] = job_id
        self._save(d)

    def clear_inflight(self, app_id: str) -> None:
        d = self._load()
        if d["inflight"].pop(app_id, None) is not None:
            self._save(d)

    def unsent(self) -> list[dict[str, Any]]:
        """Submit-phase reports the app has not acknowledged (ids and statuses only)."""
        return list(self._load()["unsent"])

    def add_unsent(self, app_id: str, kind: str, args: list[Any]) -> None:
        step = {"app_id": app_id, "kind": kind, "args": args}
        d = self._load()
        if step not in d["unsent"]:
            d["unsent"].append(step)
            self._save(d)

    def drop_unsent(self, app_id: str, kind: str, args: list[Any]) -> None:
        step = {"app_id": app_id, "kind": kind, "args": args}
        d = self._load()
        if step in d["unsent"]:
            d["unsent"].remove(step)
            self._save(d)


class ReportingClient:
    """Wraps the ApiClient for the work loop. Marks an application as in flight before
    `submitting` is reported (the call may succeed server-side yet fail client-side) and
    clears the mark only once its final report went through or was refused (409)."""

    def __init__(self, inner: Any, state: LocalState) -> None:
        self.inner, self._state = inner, state
        self._jobs: dict[str, str] = {}

    def work(self) -> dict[str, Any]:
        out: dict[str, Any] = self.inner.work()
        for a in out["applications"]:
            if isinstance(a, dict) and isinstance(a.get("nuworks_job_id"), str):
                self._jobs[str(a.get("id"))] = a["nuworks_job_id"]
        return out

    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None:
        if status == "submitting" and app_id in self._jobs:
            self._state.set_inflight(app_id, self._jobs[app_id])
        # FR-APR-8: only submit-phase finals are kept for a restart; a tailoring-phase
        # report is redone anyway because /work lists the app again.
        keep = status in FINAL and app_id in self._state.inflight()
        try:
            self._send(
                app_id,
                "status",
                [status, failure_reason],
                keep,
                lambda: self.inner.report_status(app_id, status, failure_reason),
            )
        except api.Conflict:
            if status in FINAL:
                self._state.clear_inflight(app_id)
            raise
        if status in FINAL:
            self._state.clear_inflight(app_id)

    def record_uploads(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None:
        self._send(
            app_id,
            "uploads",
            [list(uploaded), list(deleted)],
            True,
            lambda: self.inner.record_uploads(app_id, uploaded, deleted),
        )

    def _send(
        self,
        app_id: str,
        kind: str,
        args: list[Any],
        keep: bool,
        call: Callable[[], None],
    ) -> None:
        """Run `call`; a blip leaves the report in the local state file (FR-APR-8)."""
        try:
            call()
        except api.Conflict:
            self._state.drop_unsent(app_id, kind, args)  # 409 can never succeed
            raise
        except api.ApiError:  # includes Unauthorized: it can succeed after re-pairing
            if keep:
                self._state.add_unsent(app_id, kind, args)
            raise
        self._state.drop_unsent(app_id, kind, args)

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self.inner.heartbeat(
            last_scrape_at=last_scrape_at, nuworks_session=nuworks_session
        )


class DryRunClient:
    """--dry-run: reads from the app, writes nothing. Prints what it would have reported."""

    def __init__(self, inner: Any, say: Callable[[str], object] = print) -> None:
        self._inner, self._say = inner, say

    def work(self) -> dict[str, Any]:
        out: dict[str, Any] = self._inner.work()
        return out

    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None:
        self._say(
            f"[dry run] would report {app_id[:8]} -> {status} {failure_reason or ''}".rstrip()
        )

    def record_uploads(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None:
        self._say(
            f"[dry run] would record uploads for {app_id[:8]}: +{len(uploaded)} -{len(deleted)}"
        )

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self._say(f"[dry run] would send heartbeat: session {nuworks_session}")


class DryRunState(LocalState):
    """--dry-run: the in-flight mark is never persisted (a real run would try to recover
    it); NUworks uploads and deletes are still tracked locally."""

    def inflight(self) -> dict[str, str]:
        return {}

    def set_inflight(self, app_id: str, job_id: str) -> None:
        pass

    def clear_inflight(self, app_id: str) -> None:
        pass

    def unsent(self) -> list[dict[str, Any]]:
        return []

    def add_unsent(self, app_id: str, kind: str, args: list[Any]) -> None:
        pass


class Uploader(Protocol):
    def upload_pdf(self, app_id: str, pdf: bytes) -> str: ...


class StorageUploader:
    """Upload to the private `resumes` bucket under our own {user_id}/ prefix, with the
    short-lived /session JWT (never a service key). URL and anon key are public values."""

    def __init__(
        self,
        client: Any,
        supabase_url: str,
        anon_key: str,
        transport: api.Transport = api.urllib_transport,
    ) -> None:
        self._origin = api._origin(supabase_url)
        self._client, self._anon, self._t = client, anon_key, transport

    def upload_pdf(self, app_id: str, pdf: bytes) -> str:
        token = str(self._client.session()["access_token"])
        try:
            seg = token.split(".")[1]
            sub = json.loads(base64.urlsafe_b64decode(seg + "=" * (-len(seg) % 4)))[
                "sub"
            ]
        except (IndexError, ValueError, KeyError, TypeError):
            raise api.ApiError("session: token has no user") from None
        path = f"{sub}/{app_id}/resume.pdf"
        status, _ = self._t(
            "POST",
            f"{self._origin}/storage/v1/object/resumes/{path}",
            {
                "Authorization": f"Bearer {token}",
                "apikey": self._anon,
                "Content-Type": "application/pdf",
                "x-upsert": "true",
            },
            pdf,
        )
        if not 200 <= status < 300:
            raise api.ApiError(f"storage upload failed ({status})")
        return path


Generate = Callable[
    [Mapping[str, Any], list[Any], Mapping[str, Any], str | None], dict[str, Any]
]
# (content, target job title) -> (pdf, the trimmed content the pdf shows)
Render = Callable[[dict[str, Any], str], tuple[bytes, dict[str, Any]]]


def _resume(app: App) -> dict[str, Any] | None:
    return next((d for d in app["documents"] if d.get("doc_type") == "resume"), None)


def _job_title(nw: Any, app: App) -> str:
    """Cosmetic headline only: any failure just omits it."""
    try:
        return _plain(nw.job_detail(app["nuworks_job_id"]).get("job_title"), 500)
    except Exception:  # noqa: BLE001
        return ""


def make_tailor(
    *, client: Any, nw: Any, generate: Generate, render: Render, uploader: Uploader
) -> Callable[[App], None]:
    """FR-TLR-4/6/7: generate (or, for an Edit, re-render), upload, register."""

    def tailor(app: App) -> None:
        cfg = client.config()
        cur = _resume(app)
        pending = cur.get("pending_request") if cur else None
        if pending == "edit" and isinstance(cur and cur.get("content_json"), dict):
            content = cur["content_json"]  # type: ignore[index]
            title = _job_title(nw, app)
        else:
            d = nw.job_detail(app["nuworks_job_id"])
            emp = d.get("job_emp")
            job = {
                "title": _plain(d.get("job_title"), 500),
                "employer": _plain(
                    emp.get("name") if isinstance(emp, dict) else "", 500
                ),
                "description": _plain(d.get("job_desc"), 50000),
            }
            title = job["title"]
            note = cur.get("redo_note") if cur and pending == "redo" else None
            content = generate(
                normalize_profile(cfg["profile"]), cfg.get("projects", []), job, note
            )
        pdf, content = render(content, title)  # store what the PDF shows
        path = uploader.upload_pdf(app["id"], pdf)
        version = int(cur["version"]) + 1 if cur else 1
        client.register_document(
            app["id"],
            "resume",
            content,
            path,
            version,
            int(cfg.get("profile_version", 0)),
        )

    return tailor


def make_submit(
    *,
    nw: Nuworks,
    state: LocalState,
    render: Render,
    submit_fn: Callable[[Nuworks, SubmitInput], SubmitResult] = submit_application,
) -> Callable[[App], SubmitResult]:
    """FR-AGT-5: build SubmitInput from a /work item and track what NUworks changed."""

    def submit(app: App) -> SubmitResult:
        cur = _resume(app)
        content = cur.get("content_json") if cur else None
        if not isinstance(content, dict):
            return SubmitResult("failed", "the resume document is missing")
        pdf_dir = session.config_dir() / "pdfs"
        pdf_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        pdf = pdf_dir / f"{app['id']}.pdf"
        fd = os.open(pdf, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:  # the approved version, from its content
            os.fchmod(fd, 0o600)  # a pre-existing file keeps its old mode otherwise
            f.write(render(content, _job_title(nw, app))[0])
        inp = SubmitInput(
            application_id=app["id"],
            nuworks_job_id=app["nuworks_job_id"],
            approved_versions=app.get("approved_versions"),
            documents=[
                DocState(d["doc_type"], int(d["version"]), d["pending_request"])
                for d in app["documents"]
            ],
            resume_pdf=pdf,
            tracked=state.tracked(),
        )
        try:
            res = submit_fn(nw, inp)
        except Exception as e:  # SessionExpired, a browser timeout, ...
            state.apply(
                app["id"],
                tuple(getattr(e, "uploaded_ids", ())),
                tuple(getattr(e, "deleted_ids", ())),
            )
            raise
        finally:
            pdf.unlink(missing_ok=True)
        state.apply(app["id"], res.uploaded_ids, res.deleted_ids)
        return res

    return submit


RESTART_REASON = (
    "The agent restarted while submitting and could not confirm the application. "
    "Check NUworks, then tap Retry."
)


def recover_stuck(client: ReportingClient, nw: Any, state: LocalState) -> None:
    """FR-APR-6/8: an application left `submitting` by a restart. Look at the NUworks
    applied flag first; never resubmit blindly (Retry is the student's call)."""
    for app_id, job_id in state.inflight().items():
        try:
            applied = bool(nw.job_detail(job_id).get("applied"))
        except (NuworksError, TimeoutError):
            continue  # cannot tell: keep the mark, never guess, try again next start
        # SessionExpired propagates: the student logs in and restarts
        try:
            if applied:
                client.report_status(app_id, "submitted")
            else:
                client.report_status(app_id, "failed", RESTART_REASON)
        except api.Unauthorized:
            raise
        except api.Conflict:
            pass  # the app moved on; ReportingClient already cleared the mark
        except api.ApiError:
            pass  # keep the mark, try again next start


def replay_unsent(client: ReportingClient, state: LocalState) -> None:
    """FR-APR-8: re-send reports a restart cut off, in order, before `recover_stuck`.
    A failing app is skipped (its later steps need the earlier ones); others go on.
    A report that landed but lost its reply is sent again next start and gets a 409,
    which drops it. A 401 keeps everything and propagates."""
    blocked: set[str] = set()
    for s in state.unsent():
        if s["app_id"] in blocked:
            continue
        try:
            if s["kind"] == "uploads":
                up, dele = s["args"]
                client.record_uploads(s["app_id"], tuple(up), tuple(dele))
            else:
                client.report_status(s["app_id"], *s["args"])
        except api.Unauthorized:
            raise
        except api.ApiError:  # a 409 was dropped by the client; a blip stays for later
            blocked.add(s["app_id"])


@contextmanager
def pdf_renderer(
    new_page: Callable[[], Any], on_done: Callable[[], object] | None = None
) -> Iterator[Render]:
    """Turns resume content into a PDF (resume.render_pdf) on a page of the browser
    already open for NUworks. Playwright forbids a second sync instance in a thread.
    One tab per render, closed right after: a lingering tab leaves the NUworks page in
    the background, where headless Chromium throttles it. `on_done` refronts NUworks."""

    def render(
        content: dict[str, Any], title: str = ""
    ) -> tuple[bytes, dict[str, Any]]:
        page = new_page()
        try:
            return render_pdf(page, content, title)
        finally:
            page.close()
            if on_done:
                on_done()

    yield render
