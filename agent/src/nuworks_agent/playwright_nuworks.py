"""FR-AGT-5, FR-APR-6: the real `Nuworks` port over one logged-in Playwright page.

JSON calls run in the page context (`fetch` with the session cookies). The static
`Authorization: Basic` value is read from the page's own API requests at runtime and
kept only in memory: never written, logged or put in an exception. Upload goes through
the Add New Resume dialog (the multipart body was never captured); everything else is
JSON. Fixed accessible selectors only, never an LLM driving the browser. Expiry raises
`SessionExpired`, which the caller handles.
"""

import json
import os
import re
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from nuworks_agent.session import (
    HOST,
    SEARCH_URL,
    Launch,
    SessionExpired,
    check_session,
    is_login_url,
    saved_page,
)
from nuworks_agent.submit import (
    SELECTORS,
    NuworksError,
    Uploaded,
    jobresumes_body,
    parse_documents_meta,
)

BASE = f"https://{HOST}"
DOCS_PATH = "/api/v2/student/documents?all=1&json_mode=raw"
CHUNK_PATH = "/api/v3/files/chunk-file-upload"
_FETCH_JS = """async ({url, method, headers, body}) => {
  const r = await fetch(url, {method, headers, body, credentials: 'include'});
  return {status: r.status, url: r.url, text: await r.text()};
}"""
_UI_TIMEOUT_MS = 15_000
_POLL_ERRORS = 3  # consecutive failed conversion polls before giving up


class PlaywrightNuworks:
    def __init__(
        self,
        page: Any,
        *,
        sleep: Callable[[float], object] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        convert_timeout_s: float = 90,
        poll_s: float = 2,
        dry_run: bool | None = None,
        report: Callable[[str], object] = print,
    ) -> None:
        # Dry run: everything except delete and the final POST. Off unless asked
        # (flag, or NUWORKS_AGENT_DRY_RUN=1) so a real run can never be silently dry.
        self.dry_run = (
            os.environ.get("NUWORKS_AGENT_DRY_RUN") == "1"
            if dry_run is None
            else dry_run
        )
        self._report = report
        self._page = page
        self._sleep, self._clock = sleep, clock
        self._convert_timeout_s, self._poll_s = convert_timeout_s, poll_s
        self._auth: str | None = None
        self._modal_open = False
        self._found: str | None = None  # new doc id once seen, for orphan tracking
        page.on("request", self._sniff)

    def new_page(self) -> Any:
        """A fresh tab in the same browser (PDF render); caller closes it."""
        return self._page.context.new_page()

    def bring_to_front(self) -> None:
        """Headless Chromium throttles background tabs; the Apply modal never
        finishes rendering if a render tab was in front (AGT-5)."""
        self._page.bring_to_front()

    def _dialog(self) -> Any:
        return self._page.get_by_role("dialog")

    def _add_resume_button(self) -> Any:
        # By text, not role+name: the "Resume *" <label for> names this button
        # "Resume...", so get_by_role(name="add a new resume") matches nothing.
        return (
            self._dialog()
            .get_by_role("button")
            .filter(has_text=re.compile(r"add a new resume", re.IGNORECASE))
            .first
        )

    def _save_button(self) -> Any:
        # The upload form leaves two Save buttons; only one is visible.
        return (
            self._dialog().get_by_role("button", name="Save").filter(visible=True).first
        )

    def __repr__(self) -> str:  # never show the header
        return "PlaywrightNuworks()"

    def _sniff(self, request: Any) -> None:
        url = urlparse(request.url)
        if url.hostname != HOST or not url.path.startswith("/api/"):
            return
        value = (request.headers or {}).get("authorization")
        if isinstance(value, str) and value.startswith("Basic "):
            self._auth = value

    # --- JSON from the page context
    def _call(
        self, method: str, path: str, body: object = None, *, auth: bool = False
    ) -> str:
        if auth and not self._auth:
            raise NuworksError("could not read NUworks API credentials from the page")
        if urlparse(self._page.url).hostname != HOST:
            self._page.goto(SEARCH_URL)
            self._modal_open = False  # navigating away closed the Apply modal
        headers = {"x-requested-system-user": "students"}
        if body is not None:
            headers["content-type"] = "application/json"
        if self._auth and path.startswith("/api/v3/"):
            headers["authorization"] = self._auth
        try:
            r = self._page.evaluate(
                _FETCH_JS,
                {
                    "url": BASE + path,
                    "method": method,
                    "headers": headers,
                    "body": None if body is None else json.dumps(body),
                },
            )
        except (
            PlaywrightError
        ):  # incl. its TimeoutError: callers catch NuworksError only
            raise NuworksError(
                f"NUworks {path.split('?')[0]} page call failed"
            ) from None
        if r["status"] in (401, 403) or is_login_url(r["url"]):
            raise SessionExpired(f"NUworks returned {r['status']}")
        if not 200 <= r["status"] < 300:
            raise NuworksError(f"NUworks {path.split('?')[0]} returned {r['status']}")
        text = r["text"]
        return text if isinstance(text, str) else ""

    def _json(self, method: str, path: str, body: object = None, **kw: Any) -> Any:
        try:
            return json.loads(self._call(method, path, body, **kw))
        except ValueError as e:
            raise NuworksError(f"NUworks {path.split('?')[0]} was not JSON") from e

    # --- Nuworks port
    def job_detail(self, job_id: str) -> dict[str, Any]:
        data = self._json("GET", f"/api/v3/jobs/{job_id}")
        if not isinstance(data, dict):
            raise NuworksError("NUworks job detail was not an object")
        return data

    def can_apply(self, job_id: str) -> bool:
        blocked, modal = self.probe_apply(job_id)
        return modal and not blocked

    def probe_apply(self, job_id: str) -> tuple[bool, bool]:
        """(qualification block shown, Apply modal opened). `qualified` lies (research
        4.0.1): the page's "don't qualify" block, or a modal that never opens, means no.
        The modal stays open on success so `upload_resume` can use it."""
        self._modal_open = False
        page = self._page
        with self._ui("bring to front"):
            page.bring_to_front()
        with self._ui("open posting"):
            page.goto(f"{BASE}/students/app/jobs/detail/{job_id}")
        if is_login_url(page.url):
            raise SessionExpired("redirected to login")
        role, name = SELECTORS["apply_button"]
        button = page.get_by_role(role, name=name).first
        try:
            button.wait_for(state="visible", timeout=_UI_TIMEOUT_MS)
        except PlaywrightTimeoutError:
            raise NuworksError("Apply button not found on the posting page") from None
        with self._ui("check qualification"):
            blocked = page.get_by_text(SELECTORS["not_eligible_text"]).count()
        if blocked:
            return True, False
        with self._ui("click apply"):
            button.click()
        try:
            page.get_by_role("dialog").wait_for(state="visible", timeout=_UI_TIMEOUT_MS)
        except PlaywrightTimeoutError:
            return False, False
        # The dialog shell shows first; the form renders ~4 s later.
        role, name = SELECTORS["resume_picklist"][0], SELECTORS["resume_picklist"][1]
        form = self._add_resume_button().or_(
            page.get_by_role(role, name=name)  # type: ignore[arg-type]
        )
        try:
            form.first.wait_for(state="visible", timeout=_UI_TIMEOUT_MS)
        except PlaywrightTimeoutError:
            raise NuworksError("Apply form did not load") from None
        self._modal_open = True
        return False, True

    def cancel_modal(self) -> None:
        """Close the Apply modal without submitting."""
        if not self._modal_open:
            return
        self._modal_open = False
        with self._ui("cancel"):
            self._page.bring_to_front()
            self._page.get_by_role("button", name="Cancel").click()

    def document_counts(self) -> tuple[int, int]:
        try:
            return parse_documents_meta(self._json("GET", DOCS_PATH))
        except (KeyError, TypeError, ValueError) as e:
            raise NuworksError("NUworks documents list had an unexpected shape") from e

    def _documents(self) -> list[dict[str, Any]]:
        data = self._json("GET", DOCS_PATH)
        models = data.get("models") if isinstance(data, dict) else None
        if not isinstance(models, list):  # "no list" must never read as "doc is gone"
            raise NuworksError("NUworks documents list had an unexpected shape")
        return [m for m in models if isinstance(m, dict)]

    def _doc_ids(self) -> set[str]:
        return {
            str(d["student_document_id"])
            for d in self._documents()
            if "student_document_id" in d
        }

    @contextmanager
    def _ui(self, step: str) -> Iterator[None]:
        """A fixed-selector step timing out is a readable NuworksError, not a crash."""
        try:
            yield
        except PlaywrightError:  # TimeoutError is a subclass
            raise NuworksError(f"NUworks page step failed: {step}") from None

    def upload_resume(self, pdf: Path, label: str) -> Uploaded:
        if not self._modal_open:
            raise NuworksError("Apply modal is not open; cannot upload")
        if not self._auth:  # fail now, not after a document is already on NUworks
            raise NuworksError("could not read NUworks API credentials from the page")
        page = self._page
        before = self._doc_ids()  # so a retry never matches a stale doc by label
        self._found = None
        try:
            with self._ui("bring to front"):
                page.bring_to_front()
            with self._ui("add a new resume"):
                self._add_resume_button().click()
            with self._ui("choose file"):
                page.locator("input[type=file]").set_input_files(str(pdf))
            with self._ui("label"):
                page.get_by_role("textbox", name="Label").fill(label)

            def is_chunk(resp: Any) -> bool:
                return bool(urlparse(resp.url).path == CHUNK_PATH)

            with self._ui("save"), page.expect_response(is_chunk) as info:
                self._save_button().click()
            chunk = info.value
            try:
                # Live shape: {"<user file name>": {"file_id": ...}}; one file per upload.
                body = chunk.json() if chunk.status == 200 else {}
                file_id = next(
                    (v.get("file_id") for v in body.values() if isinstance(v, dict)),
                    None,
                )
            except (ValueError, AttributeError):
                file_id = None
            if not isinstance(file_id, str) or not file_id:
                raise NuworksError("NUworks upload returned no file id")
            doc_id = self._wait_converted(label, before)
        except NuworksError as e:
            raise NuworksError(str(e), uploaded_ids=self._orphans(before, label)) from e
        except SessionExpired as e:  # the doc is already on NUworks: keep its id
            if self._found:
                e.uploaded_ids = (self._found,)
            raise
        return Uploaded(file_id=file_id, student_document_id=doc_id)

    def _orphans(self, before: set[str], label: str) -> tuple[str, ...]:
        """Best effort: ids that appeared since `before` AND carry our label. A document
        the student uploads by hand mid-run must never be tracked (and later deleted)."""
        try:
            return tuple(
                sorted(
                    str(d["student_document_id"])
                    for d in self._documents()
                    if d.get("document_label") == label
                    and "student_document_id" in d
                    and str(d["student_document_id"]) not in before
                )
            )
        except (NuworksError, SessionExpired):
            return (self._found,) if self._found else ()

    def _wait_converted(self, label: str, before: set[str]) -> str:
        """Find the NEW document (id not in `before`, our label), then wait for
        conversion-status `complete` (the UI spinner lags the server)."""
        deadline = self._clock() + self._convert_timeout_s
        doc_id: str | None = None
        errors = 0
        while self._clock() < deadline:
            if doc_id is None:
                doc_id = next(
                    (
                        str(d["student_document_id"])
                        for d in self._documents()
                        if d.get("document_label") == label
                        and "student_document_id" in d
                        and str(d["student_document_id"]) not in before
                    ),
                    None,
                )
            if doc_id is not None:
                self._found = doc_id
                try:
                    state = self._call(
                        "GET", f"/api/v3/student/documents/{doc_id}/conversion-status"
                    )
                except NuworksError:  # one blip must not abort a finished upload
                    errors += 1
                    if errors >= _POLL_ERRORS:
                        raise
                else:
                    errors = 0
                    if state.strip().strip('"').lower() == "complete":
                        return doc_id
            self._sleep(self._poll_s)
        raise NuworksError("NUworks document conversion did not finish in time")

    def apply(self, job_id: str, file_id: str) -> None:
        if self.dry_run:
            self._report(f"dry run: would submit job {job_id} with the uploaded resume")
            try:
                self.cancel_modal()
            except NuworksError:
                raise NuworksError("dry run: could not click Cancel") from None
            raise NuworksError("dry run")
        self._call(
            "POST", "/api/v3/jobresumes", jobresumes_body(job_id, file_id), auth=True
        )
        self._modal_open = False

    def delete_document(self, student_document_id: str) -> None:
        """Legacy state-changing GET (research 4.2). Only ids the planner picked arrive
        here; verify it is really gone before reporting success."""
        if not re.fullmatch(r"[0-9]+", student_document_id):
            raise NuworksError("refusing to delete a document with a non-numeric id")
        if self.dry_run:
            self._report(f"dry run: would delete {student_document_id} (agent-tracked)")
            return
        self._call(
            "GET",
            f"/students/index.php?s=resume&ss=resumes&mode=del&id={student_document_id}",
        )
        if any(
            str(d.get("student_document_id")) == student_document_id
            for d in self._documents()
        ):
            raise NuworksError("NUworks document is still listed after delete")


@contextmanager
def open_nuworks(
    dry_run: bool | None = None, *, launch: Launch | None = None
) -> Iterator[PlaywrightNuworks]:
    """Headless browser on the saved session, yielding the real `Nuworks` port.

    `dry_run=None` defers to NUWORKS_AGENT_DRY_RUN=1. Raises SessionExpired when the
    saved session is missing or dead; the browser is closed on every exit path.
    """
    if check_session(launch=launch) != "ok":
        raise SessionExpired("NUworks session is not valid; run `agent login`")
    with saved_page(launch=launch) as page:
        yield PlaywrightNuworks(page, dry_run=dry_run)
