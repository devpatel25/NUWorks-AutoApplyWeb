"""FR-AGT-3: pick the new postings out of one scrape of /api/v2/jobs."""

from collections.abc import Iterable, Mapping
from typing import Any


def new_postings(
    models: Iterable[Mapping[str, Any]], seen_ids: set[str]
) -> list[Mapping[str, Any]]:
    """New postings in list order: unseen ids, first copy only, no Not Qualified."""
    seen = set(seen_ids)
    out: list[Mapping[str, Any]] = []
    for m in models:
        job_id = m["job_id"]
        if job_id in seen:
            continue
        seen.add(job_id)
        if m.get("qualified") != "Not Qualified":
            out.append(m)
    return out
