"""FR-TLR-5: deterministic no-fabrication check (red tests; module not written yet).

Profile shape is provisional (align with ConfigResponse.profile once contract lands).
"""

import copy

from nuworks_agent.fabrication import Claim, check_no_fabrication

PROFILE: dict = {
    "contact": {"name": "Ada Student", "email": "ada@northeastern.edu"},
    "education": [
        {
            "school": "Northeastern University",
            "degree": "BS",
            "field": "Computer Science",
            "start": "2021-09",
            "end": "2026-05",
            "gpa": "3.8",
        }
    ],
    "experience": [
        {
            "employer": "Acme Robotics",
            "title": "Software Engineer Intern",
            "start": "2024-07",
            "end": "2024-12",
            "bullets": [
                "Cut page load time by 30% across the dashboard",
                "Built a Python service handling 2000 requests per minute",
            ],
        }
    ],
    "projects": [
        {"title": "Manual Tracker", "summary": "Tracks jobs", "tech": ["SQLite"]}
    ],
    "skills": ["Python", "TypeScript", "C++", "Node.js", "JavaScript"],
}
PROJECTS: list[dict] = [
    {
        "source": "github",
        "repo_full_name": "ada/graph-viz",
        "title": "graph-viz",
        "summary": "Graph renderer",
        "tech": ["Rust", "WebGL"],
    }
]


def good() -> dict:
    return {
        "education": [
            {
                "school": "Northeastern University",
                "degree": "BS",
                "field": "Computer Science",
                "gpa": "3.8",
                "start": "2021-09",
                "end": "2026-05",
            }
        ],
        "experience": [
            {
                "employer": "Acme Robotics",
                "title": "Software Engineer Intern",
                "start": "2024-07",
                "end": "2024-12",
                "bullets": ["Reduced load time 30 percent on the dashboard"],
            }
        ],
        "projects": [{"title": "graph-viz", "bullets": ["Rendered graphs with Rust"]}],
        "skills": ["python", "C++", "Node.js"],
    }


def run(content: dict, projects: list[dict] | None = None, profile: dict | None = None):
    return check_no_fabrication(
        content,
        profile=PROFILE if profile is None else profile,
        projects=PROJECTS if projects is None else projects,
    )


def kinds(claims: list[Claim]) -> list[str]:
    return [c.kind for c in claims]


def test_fr_tlr_5_valid_content_passes() -> None:
    assert run(good()) == []


def test_fr_tlr_5_fabricated_employer() -> None:
    c = good()
    c["experience"][0]["employer"] = "Globex Corp"
    claims = run(c)
    assert [(x.kind, x.text) for x in claims if x.kind == "employer"] == [
        ("employer", "Globex Corp")
    ]


def test_fr_tlr_5_inflated_number() -> None:
    c = good()
    c["experience"][0]["bullets"] = ["Reduced latency 45%"]
    claims = run(c)
    assert "number" in kinds(claims)
    assert any("45" in x.text for x in claims if x.kind == "number")


def test_fr_tlr_5_number_paraphrase_normalizes() -> None:
    c = good()
    c["experience"][0]["bullets"] = [
        "Handled 2,000 requests per minute",
        "Cut load by 30 percent",
    ]
    assert run(c) == []


def test_fr_tlr_5_invented_skill() -> None:
    c = good()
    c["skills"] = ["Python", "Kubernetes"]
    claims = run(c)
    assert [(x.kind, x.text) for x in claims] == [("skill", "Kubernetes")]


def test_fr_tlr_5_skill_from_ticked_project_tech_passes() -> None:
    c = good()
    c["skills"] = ["Rust", "WebGL"]
    assert run(c) == []


def test_fr_tlr_5_skill_only_in_unticked_project_blocked() -> None:
    c = good()
    c["skills"] = ["Rust"]
    claims = run(c, projects=[])  # caller filtered the unticked repo out
    assert [(x.kind, x.text) for x in claims if x.kind == "skill"] == [
        ("skill", "Rust")
    ]


def test_fr_tlr_5_skill_whole_word_java_vs_javascript() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["skills"] = ["JavaScript"]
    c = {"skills": ["Java"]}
    assert kinds(run(c, profile=profile)) == ["skill"]
    c2 = {"skills": ["JavaScript"]}
    assert run(c2, profile=profile) == []


def test_fr_tlr_5_skill_symbols_kept() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["skills"] = ["C", "Node.js"]
    assert kinds(run({"skills": ["C++"]}, profile=profile)) == ["skill"]
    assert kinds(run({"skills": ["Node"]}, profile=profile)) == ["skill"]
    assert run({"skills": ["node.js", "c"]}, profile=profile) == []


def test_fr_tlr_5_paraphrase_reorder_case_passes() -> None:
    c = good()
    c["skills"] = ["NODE.JS", "typescript", "python"]
    c["experience"][0]["employer"] = "  acme robotics "
    c["experience"][0]["title"] = "software engineer intern"
    assert run(c) == []


def test_fr_tlr_5_invented_project_name() -> None:
    c = good()
    c["projects"] = [{"title": "Quantum Compiler"}]
    claims = run(c)
    assert [(x.kind, x.text) for x in claims] == [("project", "Quantum Compiler")]


def test_fr_tlr_5_manual_project_and_repo_name_accepted() -> None:
    c = good()
    c["projects"] = [{"title": "Manual Tracker"}, {"title": "ada/graph-viz"}]
    assert run(c) == []


def test_fr_tlr_5_changed_title() -> None:
    c = good()
    c["experience"][0]["title"] = "Senior Staff Engineer"
    assert kinds(run(c)) == ["title"]


def test_fr_tlr_5_date_outside_span() -> None:
    c = good()
    c["experience"][0]["start"] = "2023-01"  # extends the span
    assert kinds(run(c)) == ["date"]
    c2 = good()
    c2["experience"][0]["end"] = "2025-06"
    assert kinds(run(c2)) == ["date"]


def test_fr_tlr_5_date_within_span_passes() -> None:
    c = good()
    c["experience"][0]["start"] = "2024-08"
    c["experience"][0]["end"] = "2024-11"
    assert run(c) == []


def test_fr_tlr_5_wrong_school_and_degree() -> None:
    c = good()
    c["education"][0]["school"] = "MIT"
    c["education"][0]["degree"] = "PhD"
    claims = run(c)
    assert kinds(claims) == ["education", "education"]
    assert {x.text for x in claims} == {"MIT", "PhD"}


def test_fr_tlr_5_wrong_gpa() -> None:
    c = good()
    c["education"][0]["gpa"] = "4.0"
    assert [(x.kind, x.text) for x in run(c)] == [("education", "4.0")]


def test_fr_tlr_5_job_text_is_not_a_source() -> None:
    import inspect

    assert not any(
        "job" in p or "desc" in p
        for p in inspect.signature(check_no_fabrication).parameters
    )
    c = {"skills": ["Kubernetes"], "summary": "Expert in Kubernetes with 10 years"}
    job_description = "Requires Kubernetes and 10 years experience"
    assert job_description  # only present in the job text, never passed in
    assert {"skill", "number"} <= set(kinds(run(c)))


def test_fr_tlr_5_pure_and_deterministic() -> None:
    c = good()
    c["skills"] = ["Kubernetes"]
    c["experience"][0]["employer"] = "Globex"
    snap = (copy.deepcopy(c), copy.deepcopy(PROFILE), copy.deepcopy(PROJECTS))
    first = run(c)
    assert run(c) == first
    assert (c, PROFILE, PROJECTS) == snap


def test_fr_tlr_5_returns_all_claims_in_stable_order() -> None:
    c = good()
    c["experience"][0]["employer"] = "Globex"
    c["experience"][0]["bullets"] = ["Reduced latency 45%"]
    c["skills"] = ["Kubernetes", "Go"]
    claims = run(c)
    assert kinds(claims) == ["employer", "number", "skill", "skill"]
    assert [x.text for x in claims if x.kind == "skill"] == ["Kubernetes", "Go"]
    assert run(c) == claims


def test_fr_tlr_5_empty_edge_cases_do_not_raise() -> None:
    assert run({}) == []
    assert run({}, projects=[], profile={}) == []
    assert kinds(run({"skills": ["Python"]}, projects=[], profile={})) == ["skill"]
    assert run({"experience": [], "skills": []}, projects=[], profile={}) == []


def test_fr_tlr_5_claim_is_hashable_value_object() -> None:
    assert Claim("skill", "Go") == Claim("skill", "Go")
    assert len({Claim("skill", "Go"), Claim("skill", "Go")}) == 1
