"""FR-TLR-8 / OWASP A10: validate a GitHub username before it becomes a URL path segment."""

import pytest

from nuworks_agent.github import validate_github_username


@pytest.mark.parametrize("name", ["a", "octocat", "Dev-Patel", "a1-b2", "x" * 39])
def test_fr_tlr_8_accepts_valid_usernames(name: str) -> None:
    assert validate_github_username(name) == name


@pytest.mark.parametrize(
    "name",
    [
        "",
        "x" * 40,
        "-ab",
        "ab-",
        "a_b",
        "a b",
        "a/b",
        "a.b",
        "../x",
        "a?b",
        "a%2fb",
        "é",
        "a\n",
    ],
)
def test_fr_tlr_8_rejects_invalid_usernames(name: str) -> None:
    with pytest.raises(ValueError):
        validate_github_username(name)
