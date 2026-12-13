"""FR-TLR-5: no-fabrication check (red-stage stub; real check lands in the feat commit)."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

Kind = Literal[
    "employer", "title", "date", "skill", "project", "number", "education",
    "contact", "entity", "prose", "shape",
]  # fmt: skip


@dataclass(frozen=True)
class Claim:
    kind: Kind
    text: str


def check_no_fabrication(
    content: Mapping[str, object],
    *,
    profile: Mapping[str, object],
    projects: Sequence[Mapping[str, object]],
) -> list[Claim]:
    """Stub: well-typed but wrong (flags nothing), so tests fail on assertions."""
    return []
