"""FR-AGT-5, FR-APR-3, FR-APR-6: submit one approved application. Fixtures only, never real NUworks."""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from nuworks_agent.doc_cap import TrackedUpload
from nuworks_agent.submit import (
    DocState,
    NuworksError,
    SubmitInput,
    Uploaded,
    jobresumes_body,
    parse_documents_meta,
    submit_application,
)

FIX = Path(__file__).parent / "fixtures"
JOB = "0000000000000000000000000000a001"


def fx(name: str) -> dict[str, Any]:
    return json.loads((FIX / name).read_text())  # type: ignore[no-any-return]


@dataclass
class FakeNuworks:
    detail: dict[str, Any] = field(
        default_factory=lambda: fx("job_detail_qualified_empty.json")
    )
    eligible: bool = True
    count: int = 5
    maximum: int = 20
    fail_apply: bool = False
    confirm: bool = True
    calls: list[tuple[str, Any]] = field(default_factory=list)

    def job_detail(self, job_id: str) -> dict[str, Any]:
        self.calls.append(("detail", job_id))
        if self.calls.count(("apply", None)) and self.confirm:
            return {**self.detail, "applied": True}
        return self.detail

    def can_apply(self, job_id: str) -> bool:
        return self.eligible

    def document_counts(self) -> tuple[int, int]:
        return self.count, self.maximum

    def upload_resume(self, pdf: Path, label: str) -> Uploaded:
        self.calls.append(("upload", label))
        return Uploaded(file_id="file-1", student_document_id="doc-new")

    def delete_document(self, student_document_id: str) -> None:
        self.calls.append(("delete", student_document_id))

    def apply(self, job_id: str, file_id: str) -> None:
        self.calls.append(("apply", None))
        if self.fail_apply:
            raise NuworksError("NUworks rejected the application")
        self.calls.append(("apply_args", (job_id, file_id)))


def inp(**kw: Any) -> SubmitInput:
    base: dict[str, Any] = {
        "application_id": "app-1",
        "nuworks_job_id": JOB,
        "approved_versions": {"resume": 2},
        "documents": [DocState("resume", 2, "none")],
        "resume_pdf": Path("resume.pdf"),
        "tracked": [],
    }
    base.update(kw)
    return SubmitInput(**base)


def names(n: FakeNuworks) -> list[str]:
    return [c[0] for c in n.calls]


def test_fr_agt_5_body_is_exactly_position_and_resume() -> None:
    req = fx("submit_jobresumes_request.json")
    assert jobresumes_body(req["position"], req["resume"]) == {
        "position": req["position"],
        "resume": req["resume"],
    }


def test_fr_agt_5_parses_cap_metadata_from_documents_fixture() -> None:
    assert parse_documents_meta(fx("submit_documents_list.json")) == (1, 20)


def test_fr_agt_5_happy_path_submits_and_confirms_applied() -> None:
    n = FakeNuworks()
    r = submit_application(n, inp())
    assert (r.status, r.failure_reason) == ("submitted", None)
    assert ("apply_args", (JOB, "file-1")) in n.calls
    assert r.uploaded_ids == ("doc-new",)


def test_fr_apr_3_not_approved_fails_without_touching_nuworks() -> None:
    n = FakeNuworks()
    r = submit_application(n, inp(approved_versions=None))
    assert r.status == "failed"
    assert n.calls == []


@pytest.mark.parametrize(
    "docs",
    [
        [DocState("resume", 3, "none")],
        [DocState("resume", 2, "redo")],
        [DocState("resume", 2, "none"), DocState("cover_letter", 1, "none")],
        [],
    ],
)
def test_fr_apr_3_changed_documents_fail_without_submitting(
    docs: list[DocState],
) -> None:
    n = FakeNuworks()
    r = submit_application(n, inp(documents=docs))
    assert (r.status, r.failure_reason) == (
        "failed",
        "documents changed after approval",
    )
    assert n.calls == []


def test_fr_apr_6_already_applied_never_clicks_submit() -> None:
    n = FakeNuworks(detail={**fx("job_detail_qualified_empty.json"), "applied": True})
    r = submit_application(n, inp())
    assert r.status == "submitted"
    assert r.already_applied is True
    assert "upload" not in names(n) and "apply" not in names(n)


def test_fr_agt_5_email_only_posting_fails_readably() -> None:
    d = {**fx("job_detail_qualified_empty.json"), "resume_mode": "email"}
    r = submit_application(FakeNuworks(detail=d), inp())
    assert r.status == "failed" and "online" in (r.failure_reason or "")


def test_fr_agt_5_unsupplied_required_document_fails() -> None:
    d = {
        **fx("job_detail_qualified_empty.json"),
        "documents_required": ["Writing Sample"],
    }
    n = FakeNuworks(detail=d)
    r = submit_application(n, inp())
    assert r.status == "failed" and "upload" not in names(n)


def test_fr_agt_5_qualified_empty_but_modal_blocked_fails() -> None:
    n = FakeNuworks(
        eligible=False
    )  # fixture has qualified "" yet the page says not eligible
    r = submit_application(n, inp())
    assert r.status == "failed" and "qualify" in (r.failure_reason or "")
    assert "upload" not in names(n)


def test_fr_agt_5_full_cap_deletes_only_tracked_then_uploads() -> None:
    n = FakeNuworks(count=20)
    tracked = [TrackedUpload("old-1", "app-0", False), TrackedUpload("tx", None, True)]
    r = submit_application(n, inp(tracked=tracked))
    assert r.status == "submitted"
    assert r.deleted_ids == ("old-1",)
    assert [c for c in n.calls if c[0] == "delete"] == [("delete", "old-1")]
    assert names(n).index("delete") < names(n).index("upload")


def test_fr_agt_5_full_cap_without_room_fails_and_deletes_nothing() -> None:
    n = FakeNuworks(count=20)
    r = submit_application(n, inp(tracked=[]))
    assert r.status == "failed" and "limit" in (r.failure_reason or "")
    assert "delete" not in names(n) and "upload" not in names(n)


def test_fr_agt_5_nuworks_error_becomes_readable_failure() -> None:
    r = submit_application(FakeNuworks(fail_apply=True), inp())
    assert (r.status, r.failure_reason) == (
        "failed",
        "NUworks rejected the application",
    )
    assert r.uploaded_ids == ("doc-new",)  # reported so a retry can reuse it


def test_fr_apr_6_unconfirmed_submit_fails() -> None:
    r = submit_application(FakeNuworks(confirm=False), inp())
    assert r.status == "failed" and "confirm" in (r.failure_reason or "")


def test_fr_agt_5_partial_cap_delete_failure_reports_deleted_ids() -> None:
    class Flaky(FakeNuworks):
        def delete_document(self, student_document_id: str) -> None:
            if student_document_id == "old-2":
                raise NuworksError("delete failed")
            super().delete_document(student_document_id)

    n = Flaky(count=20)
    tracked = [
        TrackedUpload("old-1", "app-0", False),
        TrackedUpload("old-2", "app-9", False),
    ]
    r = submit_application(n, inp(tracked=tracked, application_id="app-1"))
    assert r.status == "failed"
    assert r.deleted_ids == ("old-1",)  # already gone on NUworks: must be recorded


def test_fr_agt_5_apply_raising_after_cap_reset_reports_deleted_and_uploaded() -> None:
    n = FakeNuworks(count=20, fail_apply=True)
    r = submit_application(n, inp(tracked=[TrackedUpload("old-1", "app-0", False)]))
    assert r.status == "failed"
    assert r.deleted_ids == ("old-1",) and r.uploaded_ids == ("doc-new",)


def test_session_expired_carrying_orphan_ids_keeps_them_through_submit() -> None:
    """The adapter attaches the orphan to SessionExpired; submit must union, not overwrite."""
    from nuworks_agent.session import SessionExpired

    class Expiring(FakeNuworks):
        def upload_resume(self, pdf: Path, label: str) -> Uploaded:
            e = SessionExpired("expired")
            e.uploaded_ids = ("orphan-1",)
            raise e

    nw = Expiring(count=20, maximum=20)
    with pytest.raises(SessionExpired) as ei:
        submit_application(nw, inp(tracked=[TrackedUpload("t1", "app-0", False)]))
    assert ei.value.uploaded_ids == ("orphan-1",)
    assert ei.value.deleted_ids == ("t1",)
