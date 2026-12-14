"""FR-AGT-5, FR-APR-3, FR-APR-6: submit one approved application on NUworks.

Pure orchestration over a `Nuworks` port, so tests use fakes and recorded fixtures.
The real adapter (Playwright page calling the JSON endpoints, D8) implements the port.
Order matters: nothing touches NUworks until the approval and document-version checks pass.
Session expiry (`SessionExpired`) is deliberately not caught: the caller waits for a login.
"""

import contextlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from nuworks_agent.doc_cap import TrackedUpload, plan_cap_reset

CHANGED_REASON = "documents changed after approval"

# Accessible roles/text seen by Playwright MCP (docs/nuworks-research.md 4.0). The adapter
# uses the JSON endpoints first; these are the fallback and the "modal opens" eligibility probe.
SELECTORS = {
    "apply_button": ("button", "apply"),
    "resume_picklist": ("combobox", "Resume *"),
    "submit_button": ("button", "Submit"),
    "success_text": "Your application has been submitted",
    "not_eligible_text": "don't qualify for this job",
}


def _tag(e: BaseException, uploaded: tuple[str, ...], deleted: tuple[str, ...]) -> None:
    """Attach what NUworks already changed to an exception on its way out, so the caller
    can still record it. Best effort: some exception types refuse new attributes."""
    with contextlib.suppress(AttributeError, TypeError):
        # Union with what the adapter already attached (an orphan found before it failed).
        have_up = tuple(getattr(e, "uploaded_ids", ()))
        have_del = tuple(getattr(e, "deleted_ids", ()))
        e.uploaded_ids = have_up + tuple(i for i in uploaded if i not in have_up)  # type: ignore[attr-defined]
        e.deleted_ids = have_del + tuple(i for i in deleted if i not in have_del)  # type: ignore[attr-defined]


class NuworksError(Exception):
    """A readable NUworks-side failure; the message becomes `failure_reason`.

    `uploaded_ids`: documents already created on NUworks before the failure (an orphan
    the caller must still track, and may later clean up).
    """

    def __init__(self, message: str, *, uploaded_ids: tuple[str, ...] = ()) -> None:
        super().__init__(message)
        self.uploaded_ids = uploaded_ids


@dataclass(frozen=True)
class DocState:
    doc_type: str
    version: int
    pending_request: str


@dataclass(frozen=True)
class Uploaded:
    file_id: str  # chunk-upload file_id: this is what /jobresumes wants
    student_document_id: str  # what delete wants and what agent_uploads tracks


@dataclass(frozen=True)
class SubmitInput:
    application_id: str
    nuworks_job_id: str
    approved_versions: Mapping[str, int] | None
    documents: Sequence[DocState]
    resume_pdf: Path
    tracked: Sequence[TrackedUpload]


@dataclass(frozen=True)
class SubmitResult:
    status: str  # "submitted" | "failed"
    failure_reason: str | None = None
    already_applied: bool = False
    uploaded_ids: tuple[str, ...] = ()
    deleted_ids: tuple[str, ...] = ()


class Nuworks(Protocol):
    def job_detail(self, job_id: str) -> dict[str, Any]: ...
    def can_apply(self, job_id: str) -> bool: ...  # page block / Apply modal opens
    def document_counts(self) -> tuple[int, int]: ...  # (current, max)
    def upload_resume(self, pdf: Path, label: str) -> Uploaded: ...
    def delete_document(self, student_document_id: str) -> None: ...
    def apply(self, job_id: str, file_id: str) -> None: ...


def jobresumes_body(job_id: str, file_id: str) -> dict[str, str]:
    """POST /api/v3/jobresumes body: exactly these two keys."""
    return {"position": job_id, "resume": file_id}


def parse_documents_meta(payload: Mapping[str, Any]) -> tuple[int, int]:
    """(current document count, maxDocumentsAllowed) from GET /api/v2/student/documents."""
    return len(payload["models"]), int(payload["metadata"]["maxDocumentsAllowed"])


def _fail(reason: str, **kw: Any) -> SubmitResult:
    return SubmitResult(status="failed", failure_reason=reason, **kw)


def _docs_match_approval(inp: SubmitInput) -> bool:
    if inp.approved_versions is None:
        return False
    if any(d.pending_request != "none" for d in inp.documents):
        return False
    return {d.doc_type: d.version for d in inp.documents} == dict(inp.approved_versions)


def _only_resume_required(detail: Mapping[str, Any]) -> bool:
    return all(
        "resume" in str(d).lower() for d in detail.get("documents_required") or []
    )


def submit_application(nw: Nuworks, inp: SubmitInput) -> SubmitResult:
    if inp.approved_versions is None:
        return _fail("application is not approved")
    if not _docs_match_approval(inp):
        return _fail(CHANGED_REASON)

    deleted: list[str] = []
    try:
        detail = nw.job_detail(inp.nuworks_job_id)
        if detail.get("applied"):  # FR-APR-6: never click submit twice
            return SubmitResult(status="submitted", already_applied=True)
        if "online" not in str(detail.get("resume_mode", "")):
            return _fail("posting does not accept online applications")
        if not _only_resume_required(detail):
            return _fail("posting requires documents the agent cannot supply")
        # `qualified` alone is unreliable (research 4.0.1): ask the page.
        if not nw.can_apply(inp.nuworks_job_id):
            return _fail("you don't qualify for this job on NUworks")

        count, maximum = nw.document_counts()
        plan = plan_cap_reset(
            max_documents=maximum,
            current_count=count,
            needed=1,
            tracked=inp.tracked,
            submitting_application_id=inp.application_id,
        )
        if not plan.ok:
            return _fail(plan.failure_reason or "NUworks document limit full")
        for doc_id in plan.delete_ids:
            nw.delete_document(doc_id)
            deleted.append(doc_id)
    except NuworksError as e:
        return _fail(str(e), deleted_ids=tuple(deleted))
    except Exception as e:  # SessionExpired, a browser timeout, ...: keep the ids
        _tag(e, (), tuple(deleted))
        raise

    uploaded: list[str] = []
    try:
        up = nw.upload_resume(inp.resume_pdf, f"Resume {inp.application_id[:8]}")
        uploaded.append(up.student_document_id)
        nw.apply(inp.nuworks_job_id, up.file_id)
        if not nw.job_detail(inp.nuworks_job_id).get("applied"):
            return _fail(
                "NUworks did not confirm the application",
                uploaded_ids=tuple(uploaded),
                deleted_ids=tuple(deleted),
            )
    except NuworksError as e:
        uploaded.extend(i for i in e.uploaded_ids if i not in uploaded)
        return _fail(str(e), uploaded_ids=tuple(uploaded), deleted_ids=tuple(deleted))
    except Exception as e:
        _tag(e, tuple(uploaded), tuple(deleted))
        raise
    return SubmitResult(
        status="submitted", uploaded_ids=tuple(uploaded), deleted_ids=tuple(deleted)
    )
