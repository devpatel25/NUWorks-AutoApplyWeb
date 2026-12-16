"""GitHub username check (OWASP A10): the name becomes a URL path segment, so validate it first."""

import re

# 1-39 chars, ASCII alphanumerics and single hyphens inside, no leading/trailing hyphen.
_USERNAME = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?")


def validate_github_username(name: str) -> str:
    if not _USERNAME.fullmatch(name):
        raise ValueError("invalid GitHub username")
    return name
