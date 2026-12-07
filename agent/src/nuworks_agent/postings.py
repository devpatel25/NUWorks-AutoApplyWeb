"""FR-AGT-3: pick the new postings out of one scrape of /api/v2/jobs."""

from collections.abc import Iterable, Mapping
from typing import Any


def new_postings(
    models: Iterable[Mapping[str, Any]], seen_ids: set[str]
) -> list[Mapping[str, Any]]:
    return []  # stub: red must fail on assertions, not imports
