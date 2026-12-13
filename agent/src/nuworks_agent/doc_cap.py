"""FR-AGT-5: document-cap planner. Pure decision: which tracked uploads to delete.

Only the agent's own tracked uploads (undeleted agent_uploads rows) are ever
returned. The student's own documents are the untracked remainder of
current_count, so they can never appear in the plan. The transcript and the
uploads of the application being submitted are always kept. When deleting every
eligible upload still would not make room, nothing is deleted and the plan fails.
"""

from collections.abc import Iterable
from dataclasses import dataclass

FULL_REASON = "NUworks document limit full: delete some of your own documents"


@dataclass(frozen=True)
class TrackedUpload:
    nuworks_document_id: str
    application_id: str | None
    is_transcript: bool


@dataclass(frozen=True)
class CapPlan:
    ok: bool
    delete_ids: tuple[str, ...]
    failure_reason: str | None


def plan_cap_reset(
    *,
    max_documents: int,
    current_count: int,
    needed: int,
    tracked: Iterable[TrackedUpload],
    submitting_application_id: str,
) -> CapPlan:
    """Plan deletions so `needed` new documents fit under `max_documents`."""
    if current_count + needed <= max_documents:
        return CapPlan(ok=True, delete_ids=(), failure_reason=None)
    candidates = dict.fromkeys(  # ordered, de-duplicated
        u.nuworks_document_id
        for u in tracked
        if not u.is_transcript and u.application_id != submitting_application_id
    )
    if current_count - len(candidates) + needed > max_documents:
        return CapPlan(ok=False, delete_ids=(), failure_reason=FULL_REASON)
    return CapPlan(ok=True, delete_ids=tuple(candidates), failure_reason=None)
