"""FR-AGT-3: new postings = job-id diff against what the agent has seen.

Diff by id, not "stop at the newest seen": list order within a day is not by
creation, so stopping early can miss postings (docs/nuworks/architecture.md C21).
"""

from nuworks_agent.postings import new_postings


def job(job_id: str, qualified: str = "") -> dict[str, str]:
    return {"job_id": job_id, "job_title": f"Job {job_id}", "qualified": qualified}


def test_fr_agt_3_keeps_only_unseen_ids_even_after_a_seen_one() -> None:
    models = [job("a"), job("b"), job("c")]
    assert [m["job_id"] for m in new_postings(models, seen_ids={"b"})] == ["a", "c"]


def test_fr_agt_3_dedupes_ids_repeated_across_pages() -> None:
    models = [job("a"), job("b"), job("a")]
    assert [m["job_id"] for m in new_postings(models, seen_ids=set())] == ["a", "b"]


def test_fr_agt_3_hides_not_qualified_postings() -> None:
    models = [job("a", qualified="Not Qualified"), job("b")]
    assert [m["job_id"] for m in new_postings(models, seen_ids=set())] == ["b"]
