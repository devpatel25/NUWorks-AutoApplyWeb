"""FR-AGT-5: document-cap planner. Pure decision: which tracked uploads to delete.

Only the agent's own tracked uploads are ever returned. The student's own
documents are the untracked remainder of current_count and can never appear.
Design decision: when the reset cannot free enough room it deletes nothing and
fails (no pointless destruction).
"""

from nuworks_agent.doc_cap import CapPlan, TrackedUpload, plan_cap_reset

FULL_REASON = "NUworks document limit full: delete some of your own documents"
CURRENT = "app-current"


def up(
    doc_id: str, app: str | None = "app-old", transcript: bool = False
) -> TrackedUpload:
    return TrackedUpload(
        nuworks_document_id=doc_id, application_id=app, is_transcript=transcript
    )


def test_fr_agt_5_under_cap_deletes_nothing() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=5,
        needed=3,
        tracked=[up("d1"), up("d2")],
        submitting_application_id=CURRENT,
    )
    assert plan == CapPlan(ok=True, delete_ids=(), failure_reason=None)


def test_fr_agt_5_exactly_filling_the_cap_needs_no_delete() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=7,
        needed=3,
        tracked=[up("d1")],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is True
    assert plan.delete_ids == ()


def test_fr_agt_5_at_cap_deletes_all_tracked_deletable_in_input_order() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=2,
        tracked=[up("d3"), up("d1"), up("d2")],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is True
    assert plan.delete_ids == ("d3", "d1", "d2")  # all, not minimal; stable order
    assert plan.failure_reason is None


def test_fr_agt_5_only_protected_docs_left_fails_with_reason_and_deletes_nothing() -> (
    None
):
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,  # 8 student's own + 2 protected tracked
        needed=1,
        tracked=[up("t", transcript=True), up("c", app=CURRENT)],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is False
    assert plan.delete_ids == ()
    assert plan.failure_reason == FULL_REASON


def test_fr_agt_5_transcript_never_deleted_even_if_it_would_free_room() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=1,
        tracked=[up("t", app=None, transcript=True), up("d1")],
        submitting_application_id=CURRENT,
    )
    assert "t" not in plan.delete_ids
    assert plan.delete_ids == ("d1",)


def test_fr_agt_5_transcript_alone_would_free_room_but_is_kept() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=1,
        tracked=[up("t", app=None, transcript=True)],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is False
    assert plan.delete_ids == ()


def test_fr_agt_5_current_application_uploads_never_deleted() -> None:
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=1,
        tracked=[up("c1", app=CURRENT), up("d1"), up("c2", app=CURRENT)],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is True
    assert plan.delete_ids == ("d1",)


def test_fr_agt_5_still_no_room_after_deleting_all_eligible_fails_with_spec_reason() -> (
    None
):
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,  # 8 student's own, 2 tracked deletable
        needed=3,
        tracked=[up("d1"), up("d2")],
        submitting_application_id=CURRENT,
    )
    assert plan.ok is False
    assert plan.failure_reason == FULL_REASON
    assert plan.delete_ids == ()  # decision: delete none when it cannot free room


def test_fr_agt_5_student_own_docs_untouched_ids_only_from_tracked_no_dupes() -> None:
    tracked = [up("d1"), up("d2"), up("d1")]  # duplicate in input
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=1,
        tracked=tracked,
        submitting_application_id=CURRENT,
    )
    assert plan.ok is True
    assert set(plan.delete_ids) <= {u.nuworks_document_id for u in tracked}
    assert len(plan.delete_ids) == len(set(plan.delete_ids))
    assert plan.delete_ids == ("d1", "d2")


def test_fr_agt_5_id_protected_in_any_row_is_never_deleted() -> None:
    # The same NUworks document id appears as the transcript and as a plain row: fail safe.
    plan = plan_cap_reset(
        max_documents=10,
        current_count=10,
        needed=1,
        tracked=[up("x", app=None, transcript=True), up("x"), up("d1")],
        submitting_application_id=CURRENT,
    )
    assert "x" not in plan.delete_ids
    assert plan.delete_ids == ("d1",)
