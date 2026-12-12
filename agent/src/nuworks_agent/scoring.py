"""FR-AGT-4: keyword-overlap score. Sorts the feed only, never hides a job (spec 5.5)."""

import html
import re

_TAG = re.compile(r"<[^>]+>")


def score_job(
    profile_terms: list[str], *, title: str, description_html: str, qualifications: str
) -> tuple[int, list[str]]:
    """Return (0-100 score, matched terms in profile order)."""
    terms = list(dict.fromkeys(t for t in profile_terms if t.strip()))
    if not terms:
        return 0, []
    text = " ".join(
        [title, html.unescape(_TAG.sub(" ", description_html)), qualifications]
    )
    # Word edges by hand, not \b: \b fails next to symbols like "C++" and "Node.js".
    matched = [
        t
        for t in terms
        if re.search(rf"(?<![\w.+#]){re.escape(t)}(?![\w+#])", text, re.IGNORECASE)
    ]
    return round(100 * len(matched) / len(terms)), matched
