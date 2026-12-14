"""FR-AGT-5: `agent nuworks-check`, a local live smoke that talks to NUworks only.

Always dry run: no app/Supabase calls, no delete, no final POST. Prints only ids, counts
and booleans (no names, no header values) so the output is safe to paste back.
"""

from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from nuworks_agent.doc_cap import TrackedUpload, plan_cap_reset
from nuworks_agent.session import SessionExpired
from nuworks_agent.submit import NuworksError

_CHECK_APP = (
    "nuworks-check"  # tracked uploads from this command belong to no application
)


def _yn(flag: bool) -> str:
    return "yes" if flag else "no"


def nuworks_check(
    nw: Any,
    job_id: str,
    *,
    pdf: Path | None,
    label: str,
    tracked: Sequence[TrackedUpload],
    record: Callable[[tuple[str, ...]], object],
    report: Callable[[str], object] = print,
) -> int:
    if not getattr(nw, "dry_run", False):
        raise ValueError("nuworks-check requires a dry-run adapter")
    try:
        detail = nw.job_detail(job_id)
        report(f"applied: {_yn(bool(detail.get('applied')))}")
        report(f"online apply: {_yn('online' in str(detail.get('resume_mode', '')))}")
        blocked, modal = nw.probe_apply(job_id)
        report(f"qualification block: {_yn(blocked)}")
        report(f"apply modal opens: {_yn(modal)}")
        count, maximum = nw.document_counts()
        report(f"documents: {count}/{maximum}")
        if pdf is not None and modal:
            _upload(nw, pdf, label, count, maximum, tracked, record, report)
    except NuworksError as e:
        report(f"failed: {e}")
        return 1
    finally:
        try:
            nw.cancel_modal()
            report("cancelled; nothing submitted, nothing deleted")
        except NuworksError as e:
            report(f"could not click Cancel: {e}")
    return 0


def _upload(
    nw: Any,
    pdf: Path,
    label: str,
    count: int,
    maximum: int,
    tracked: Sequence[TrackedUpload],
    record: Callable[[tuple[str, ...]], object],
    report: Callable[[str], object],
) -> None:
    plan = plan_cap_reset(
        max_documents=maximum,
        current_count=count,
        needed=1,
        tracked=tracked,
        submitting_application_id=_CHECK_APP,
    )
    if not plan.ok:
        report(f"cap: cannot free a slot ({plan.failure_reason}); not uploading")
        return
    for doc_id in plan.delete_ids:
        report(f"would delete {doc_id} (agent-tracked)")
    if plan.ok and not plan.delete_ids:
        report("cap: room available")
    try:
        up = nw.upload_resume(pdf, label)
    except (NuworksError, SessionExpired) as e:
        record(
            tuple(getattr(e, "uploaded_ids", ()))
        )  # a leftover doc must stay cleanable
        raise
    record((up.student_document_id,))
    report(f"uploaded document id: {up.student_document_id}")
    report("conversion complete; resume would be selected here")
