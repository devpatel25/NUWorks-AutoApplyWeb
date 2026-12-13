"""FR-TLR-5: deterministic no-fabrication check for generated documents.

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


# --- review follow-ups (FR-TLR-5) ---


def test_fr_tlr_5_prose_invented_names_without_digits() -> None:
    c = {"body": "Over the years I worked at Google using Kubernetes daily."}
    assert [(x.kind, x.text) for x in run(c)] == [
        ("entity", "Google"),
        ("skill", "Kubernetes"),
    ]
    assert run({"body": "I built Python services at Acme Robotics."}) == []


def test_fr_tlr_5_prose_dates_checked_against_supporting_record() -> None:
    assert run({"body": "In 2024 I cut page load time on the dashboard."}) == []
    assert run({"body": "In 2024-07 I cut page load time on the dashboard."}) == []
    # "since" means ongoing; Acme ended in Dec 2024.
    assert kinds(
        run({"body": "Since 2024-07 I cut page load time on the dashboard."})
    ) == ["date"]
    assert kinds(run({"body": "In 2019 I cut page load time on the dashboard."})) == [
        "date"
    ]
    # Acme ran Jul-Dec 2024: a March 2024 claim is outside it.
    assert [
        (x.kind, x.text) for x in run({"body": "In March 2024 I cut load time."})
    ] == [("date", "march 2024")]
    # A bare 4-digit count is a quantity, not a year.
    assert kinds(run({"body": "I managed 2024 engineers."})) == ["number", "prose"]


def test_fr_tlr_5_unticked_github_row_in_profile_is_not_a_source() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["projects"].append(
        {
            "title": "old-repo",
            "source": "github",
            "tech": ["Haskell"],
            "summary": "up 77%",
        }
    )
    c = {"projects": [{"title": "old-repo", "tech": ["Haskell"]}]}
    assert kinds(run(c, profile=profile)) == ["project", "skill"]
    assert kinds(run({"body": "Gained 77% speed"}, profile=profile)) == ["number"]


def test_fr_tlr_5_title_must_belong_to_same_employer() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["experience"].append(
        {
            "employer": "Globex",
            "title": "Director",
            "start": "2020-01",
            "end": "2021-01",
        }
    )
    c = good()
    c["experience"][0]["title"] = "Director"
    assert [(x.kind, x.text) for x in run(c, profile=profile)] == [
        ("title", "Director")
    ]


def test_fr_tlr_5_education_record_and_gpa_numeric() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["education"].append(
        {"school": "Other U", "degree": "PhD", "field": "Physics", "gpa": "4.0"}
    )
    c = good()
    c["education"][0]["degree"] = "PhD"
    assert [(x.kind, x.text) for x in run(c, profile=profile)] == [("education", "PhD")]
    c2 = good()
    c2["education"][0]["gpa"] = "3.80"
    assert run(c2) == []


def test_fr_tlr_5_date_range_must_fit_one_span_and_be_ordered() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["experience"].append(
        {"employer": "Acme Robotics", "title": "Software Engineer Intern",
         "start": "2025-01", "end": "2025-03"}
    )  # fmt: skip
    c = good()
    c["experience"][0]["start"], c["experience"][0]["end"] = "2024-08", "2025-02"
    assert kinds(run(c, profile=profile)) == ["date"]
    c["experience"][0]["start"], c["experience"][0]["end"] = "2024-11", "2024-08"
    assert kinds(run(c)) == ["date"]


def test_fr_tlr_5_dates_reported_for_unknown_employer() -> None:
    c = good()
    c["experience"][0]["employer"] = "Globex"
    c["experience"][0]["start"] = "2010-01"
    assert kinds(run(c)) == ["employer", "date"]


def test_fr_tlr_5_number_units_and_sign_kept() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["skills"].append("managed 45 servers")
    for text in ("cut latency 45%", "gained 30x", "down -30%", "up .5%"):
        assert kinds(run({"body": text}, profile=profile)) == ["number"], text
    assert run({"body": "cut load by thirty percent"}) == []
    assert kinds(run({"body": "cut load by thirty-five percent"})) == ["number"]


def test_fr_tlr_5_project_aliases_languages_and_shapes() -> None:
    assert [
        (x.kind, x.text) for x in run({"projects": [{"repo_full_name": "bob/x"}]})
    ] == [("project", "bob/x")]
    c = {"projects": [{"title": "graph-viz", "languages": ["Cobol"]}]}
    assert [(x.kind, x.text) for x in run(c)] == [("skill", "Cobol")]
    assert kinds(run({"experience": {"employer": "X"}})) == ["shape"]
    assert kinds(run({"work_history": [{"employer": "X"}]})) == ["shape"]
    assert kinds(run({"experience": [{"employer": {"a": 1}}]})) == ["shape"]
    assert kinds(run({"skills": [{"n": "Python"}]})) == ["shape"]


def test_fr_tlr_5_prose_unsupported_claims_blocked() -> None:
    import inspect

    assert "allowed_terms" not in inspect.signature(check_no_fabrication).parameters
    for body in (
        "I am excited to join Globex.",
        "I worked at Globex.",
        "Globex employed me.",
        "I used kubernetes daily.",
        "Led the engineering team.",
    ):
        assert run({"body": body}), body
    assert kinds(run({"body": "I used kubernetes daily."})) == ["skill"]
    assert kinds(run({"body": "Led the engineering team."})) == ["prose"]
    c = good()
    c["experience"][0]["bullets"] = ["Rendered graphs with Rust"]  # project fact
    assert kinds(run(c)) == ["prose"]


def test_fr_tlr_5_number_scale_unicode_and_context() -> None:
    for body in (
        "Handled 2,000k requests per minute",
        "Increased revenue by 30%",
        "Cut load by f\u0131ve percent",
        "Cut load by TH\u0130RTY percent",
        "Cut load by thirty-f\u0131ve percent",
        "Cut load by \u0663\u0665%",  # Arabic-Indic 35
    ):
        assert "number" in kinds(run({"body": body})), body


def test_fr_tlr_5_repo_backed_profile_row_is_not_a_source() -> None:
    profile = copy.deepcopy(PROFILE)
    profile["projects"].append(
        {"title": "secret-repo", "repo_full_name": "ada/secret-repo", "tech": ["Elm"]}
    )
    c = {"projects": [{"title": "secret-repo"}], "skills": ["Elm"]}
    assert kinds(run(c, profile=profile)) == ["project", "skill"]


def test_fr_tlr_5_project_aliases_and_dates_resolve_to_one_project() -> None:
    projects = [
        *PROJECTS,
        {"repo_full_name": "ada/other", "title": "other", "summary": "Other tool",
         "start": "2023-01", "end": "2023-06"},
    ]  # fmt: skip
    mixed = {"projects": [{"title": "graph-viz", "repo_full_name": "ada/other"}]}
    assert [(x.kind, x.text) for x in run(mixed, projects=projects)] == [
        ("project", "ada/other")
    ]
    borrowed = {
        "projects": [{"title": "graph-viz", "start": "2023-01", "end": "2023-06"}]
    }
    assert kinds(run(borrowed, projects=projects)) == ["date", "date"]
    assert kinds(run({"projects": [{"bullets": ["Graph renderer"]}]})) == ["shape"]


def test_fr_tlr_5_structured_fields_contact_and_urls() -> None:
    c = good()
    c["experience"][0]["start"] = ["2100-01"]
    assert kinds(run(c)) == ["shape"]
    c = good()
    c["experience"][0]["languages"] = ["Cobol"]
    assert [(x.kind, x.text) for x in run(c)] == [("skill", "Cobol")]
    c = good()
    c["experience"][0]["url"] = "https://example.com"
    assert kinds(run(c)) == ["shape"]
    assert (
        run({"contact": {"name": "ada student", "email": "ADA@northeastern.edu"}}) == []
    )
    fake = {"contact": {"email": "someone@example.com", "phone": "555"}}
    assert [(x.kind, x.text) for x in run(fake)] == [
        ("contact", "someone@example.com"),
        ("contact", "555"),
    ]
    ok_url = "https://github.com/ada/graph-viz"
    assert run({"projects": [{"title": "graph-viz", "url": ok_url}]}) == []
    slash = {"title": "graph-viz", "url": ok_url + "/"}  # a different URL
    assert run({"projects": [slash]}) == [Claim("project", ok_url + "/")]
    bad_url = "https://github.com/evil/graph-viz"
    assert [
        (x.kind, x.text)
        for x in run({"projects": [{"title": "graph-viz", "url": bad_url}]})
    ] == [("project", bad_url)]


def test_fr_tlr_5_same_fact_reported_once() -> None:
    c = good()
    c["skills"] = ["Rust"]
    c["summary"] = "Rust developer. I love Rust."
    assert [(x.kind, x.text) for x in run(c, projects=[])].count(("skill", "Rust")) == 1


# --- review round 2 (FR-TLR-5) ---


def mini(*rows: dict) -> dict:
    exp = [{"employer": "Acme", "title": "Eng", "start": "2020-01", "end": "2020-06"}]
    return {"skills": ["Python"], "experience": [{**exp[0], **r} for r in rows]}


def check(body: str, profile: dict, projects: list[dict] | None = None) -> list:
    out = check_no_fabrication({"body": body}, profile=profile, projects=projects or [])
    return [(x.kind, x.text) for x in out]


def test_fr_tlr_5_facts_bind_direction_and_metric() -> None:
    p = mini({"bullets": ["Cut dashboard load time by 30%"]})
    assert check("Increased dashboard load time by 30%", p) == [("number", "30%")]
    assert check("Reduced dashboard load time by 30%", p) == []
    assert check("Lowered load time 30 percent", p) == []
    p2 = mini({"bullets": ["Handled 12 requests", "Managed 5 servers"]})
    assert check("Managed 12 servers", p2) == [("number", "12")]
    assert check("Managed five servers", p2) == []


def test_fr_tlr_5_one_record_explains_the_whole_row() -> None:
    p = mini(
        {"bullets": ["Cut latency by 30%"]},
        {"start": "2021-01", "end": "2021-06", "bullets": ["Built a dashboard"]},
    )
    row = {"employer": "Acme", "title": "Eng", "start": "2021-01", "end": "2021-06"}
    assert run({"experience": [{**row, "bullets": ["Built a dashboard"]}]}, [], p) == []
    claims = run({"experience": [{**row, "bullets": ["Cut latency by 30%"]}]}, [], p)
    assert claims != []
    projects = [
        {"title": "Graph", "repo_full_name": "me/graph", "url": "https://x.dev/a",
         "summary": "Graph renderer", "start": "2020-01", "end": "2020-03"},
        {"title": "Graph", "repo_full_name": "me/graph2", "url": "https://x.dev/b",
         "summary": "Chat bot", "start": "2022-01", "end": "2022-03"},
    ]  # fmt: skip
    mixed = {"title": "Graph", "url": "https://x.dev/a", "start": "2022-01",
             "end": "2022-03", "bullets": ["Chat bot"]}  # fmt: skip
    assert run({"projects": [mixed]}, projects, {}) != []
    assert run({"projects": [{**mixed, "url": "https://x.dev/b"}]}, projects, {}) == []


def test_fr_tlr_5_prose_ranges_are_one_unit() -> None:
    p = mini(
        {"start": "2020-02", "end": "2020-03", "bullets": ["Cut latency by 30%"]},
        {"start": "2021-11", "end": "2021-12", "bullets": ["Cut latency by 30%"]},
    )
    assert check("2020-02 to 2021-11: Cut latency by 30%", p) == [
        ("date", "2020-02 to 2021-11")
    ]
    assert kinds(
        run({"body": "Cut latency by 30% from 2020-02 to present"}, [], p)
    ) == ["date"]
    assert check("From 2020-02 to 2020-03 I cut latency by 30%", p) == []
    assert kinds(run({"body": "From 2020-03 to 2020-02 I cut latency"}, [], p)) == [
        "date"
    ]
    open_p = mini({"start": "2020-02", "end": "present", "bullets": ["Cut latency"]})
    assert check("Cut latency from 2020-02 to present", open_p) == []


def test_fr_tlr_5_quantity_forms() -> None:
    p = mini({"bullets": ["Handled 12 requests per minute for the service"]})
    for body in (
        "Handled 12 million requests per minute for the service",
        "Handled 12 times more requests per minute for the service",
        "Handled 12 x more requests per minute for the service",
    ):
        assert "number" in [k for k, _ in check(body, p)], body
    p2 = mini({"bullets": ["Managed 5 servers"]})
    assert check("Managed six servers", p2) == [("number", "6")]
    assert check("Managed \u0666 servers", p2) == [("number", "6")]


def test_fr_tlr_5_one_authorised_skill_set() -> None:
    p = mini({"bullets": ["I worked with Python", "Used Rust"], "tech": ["Go"]})
    assert check("I worked with Python and cobol", p) == [
        ("prose", "I worked with Python and cobol")
    ]
    assert check("Used Rust", p) == [("skill", "Rust")]
    assert run({"skills": ["Go"]}, [], p) == [Claim("skill", "Go")]


def test_fr_tlr_5_repo_id_and_url_exact() -> None:
    projects = [{"title": "Graph", "repo_full_name": "me/Graph",
                 "url": "https://x.dev/Graph"}]  # fmt: skip
    assert run({"projects": [{"repo_full_name": "Graph"}]}, projects, {}) == [
        Claim("project", "Graph")
    ]
    assert run({"projects": [{"repo_full_name": "me/Graph"}]}, projects, {}) == []
    lower = {"title": "Graph", "url": "https://x.dev/graph"}
    assert run({"projects": [lower]}, projects, {}) == [
        Claim("project", "https://x.dev/graph")
    ]
    assert (
        run({"projects": [{**lower, "url": "HTTPS://X.DEV/Graph"}]}, projects, {}) == []
    )


def test_fr_tlr_5_free_text_types_validated() -> None:
    p = mini({"bullets": ["Cut latency by 30%"]})
    row = {"employer": "Acme", "title": "Eng"}
    mapped = {**row, "bullets": [{"Worked at Globex": "Cut latency by 30%"}]}
    assert run({"experience": [mapped]}, [], p) == [Claim("shape", "bullets")]
    assert run({"experience": [{**row, "summary": False}]}, [], p) == [
        Claim("shape", "summary")
    ]
    assert run({"summary": True}, [], p) == [Claim("shape", "summary")]


# --- review round 3 (FR-TLR-5) ---


def test_fr_tlr_5_malformed_urls_never_raise() -> None:
    assert run(
        {"projects": [{"title": "G", "url": "https://["}]}, [{"title": "G"}], {}
    ) == [Claim("project", "https://[")]
    assert run({}, [{"title": "G", "url": "https://["}], {}) == []
    sel = {"title": "G", "url": "https://x.dev"}
    assert run({"projects": [sel]}, [{"title": "G", "url": "https://["}], {}) == [
        Claim("project", "https://x.dev")
    ]


def test_fr_tlr_5_quantities_and_actors_stay_bound() -> None:
    p = mini({"bullets": ["Managed 5 servers and 12 databases"]})
    assert check("Managed 5 servers and 12 databases", p) == []
    assert check("Managed 12 servers and 5 databases", p) != []
    p2 = mini({"bullets": ["Reduced load time to 30%"]})
    assert check("Reduced load time by 30%", p2) == [("number", "30%")]
    assert check("Lowered load time to 30%", p2) == []
    p3 = mini({"bullets": ["Acme acquired Globex"]})
    assert check("Globex acquired Acme", p3) == [("prose", "Globex acquired Acme")]


def test_fr_tlr_5_between_and_since_are_intervals() -> None:
    p = mini(
        {"start": "2020-02", "end": "2020-05", "bullets": ["Cut latency"]},
        {"start": "2021-03", "end": "2021-06", "bullets": ["Cut latency"]},
    )
    assert kinds(run({"body": "Cut latency between 2020-04 and 2021-04"}, [], p)) == [
        "date"
    ]
    assert check("Cut latency between 2020-03 and 2020-04", p) == []
    assert kinds(run({"body": "Cut latency since 2020-03"}, [], p)) == ["date"]
    ongoing = mini({"start": "2020-01", "end": "present", "bullets": ["Cut latency"]})
    assert check("Cut latency since 2020-03", ongoing) == []


def test_fr_tlr_5_title_symbols_kept() -> None:
    p = {"experience": [{"employer": "Acme", "title": "C++ Developer"}]}
    c = {"experience": [{"employer": "Acme", "title": "C Developer"}]}
    assert run(c, [], p) == [Claim("title", "C Developer")]
    c2 = {"experience": [{"employer": "acme", "title": "c++ developer"}]}
    assert run(c2, [], p) == []


def test_fr_tlr_5_tech_scoped_to_authorised_set_and_project() -> None:
    assert check("Used Go", mini({"bullets": ["Used Go"]})) == [("skill", "Go")]
    projects = [
        {"title": "Graph", "summary": "Graph renderer", "tech": ["WebGL"]},
        {"title": "Chat", "summary": "Chat bot", "tech": ["Rust"]},
    ]
    assert run({"projects": [{"title": "Graph", "tech": ["Rust"]}]}, projects, {}) == [
        Claim("skill", "Rust")
    ]
    row = {"title": "Graph", "bullets": ["Graph renderer in Rust"]}
    assert run({"projects": [row]}, projects, {}) == [Claim("skill", "Rust")]
    assert run({"projects": [{"title": "Chat", "tech": ["Rust"]}]}, projects, {}) == []


def test_fr_tlr_5_contact_url_path_case_kept() -> None:
    p = {"contact": {"portfolio": "https://x.dev/Ada"}}
    assert run({"contact": {"portfolio": "https://x.dev/ada"}}, [], p) == [
        Claim("contact", "https://x.dev/ada")
    ]
    assert run({"contact": {"portfolio": "HTTPS://X.dev/Ada"}}, [], p) == []


def test_fr_tlr_5_valid_wording_variants_pass() -> None:
    assert (
        check(
            "Created an internal dashboard",
            mini({"bullets": ["Built an internal dashboard"]}),
        )
        == []
    )
    assert (
        check("Cut latency by 30  percent", mini({"bullets": ["Cut latency by 30%"]}))
        == []
    )
    oct_p = mini({"start": "2020-09", "end": "2020-12", "bullets": ["Cut latency"]})
    assert check("Cut latency in Oct. 2020", oct_p) == []
    assert kinds(run({"body": "Cut latency in Oct. 2021"}, [], oct_p)) == ["date"]


def test_fr_tlr_5_gpa_is_a_prose_fact() -> None:
    p = {"education": [{"school": "State University", "degree": "BS", "gpa": "3.8"}]}
    assert check("I earned a GPA of 3.8 at State University", p) == []
    assert check("Graduated with a 3.8 GPA", p) == []
    assert check("I earned a GPA of 3.9 at State University", p) == [("number", "3.9")]


# --- review round 4 (FR-TLR-5) ---


def test_fr_tlr_5_token_markers_in_input_never_raise() -> None:
    p = mini({"bullets": ["Cut zzq0zz latency "]})
    assert check("Cut latency", p) == []
    assert check("Cut zzq0zz latency ", mini({"bullets": ["Cut latency"]}))


def test_fr_tlr_5_clauses_polarity_and_roles_bound() -> None:
    p = mini({"bullets": ["Reduced latency by 30% and costs by 45%"]})
    assert check("Reduced latency by 30% and costs by 45%", p) == []
    assert check("Reduced costs by 30% and latency by 45%", p) != []
    for source in ("Never managed a team", "Didn't manage a team"):
        assert check("Managed a team", mini({"bullets": [source]})) == [
            ("prose", "Managed a team")
        ], source
    roles = mini({"bullets": ["The engineer mentored the students"]})
    assert check("The students mentored the engineer", roles) != []


def test_fr_tlr_5_names_match_in_full() -> None:
    p = {
        "experience": [
            {"employer": "Amazon", "title": "Eng", "bullets": ["Built tools"]}
        ]
    }
    assert check("Built tools at Amazon", p) == []
    assert check("Built tools at Amazonia", p) == [("entity", "Amazonia")]


def test_fr_tlr_5_year_counts_and_date_order() -> None:
    p = mini(
        {"start": "2010-01", "end": "2020-12",
         "bullets": ["Raised throughput, measured in requests per second"]}
    )  # fmt: skip
    body = "Raised throughput from 2010 to 2020 requests per second"
    assert kinds(run({"body": body}, [], p)) == ["number", "number"]
    dated = mini(
        {"start": "2021-01", "end": "2022-12",
         "bullets": ["Joined in March 2021 and left in May 2022"]}
    )  # fmt: skip
    assert check("Joined in March 2021 and left in May 2022", dated) == []
    assert check("Joined in May 2022 and left in March 2021", dated) != []


def test_fr_tlr_5_tech_inside_words_and_any_case() -> None:
    p = {"experience": [{"employer": "A", "title": "B",
                         "bullets": ["Built Java-based tooling", "Built go tooling"]}]}  # fmt: skip
    assert check("Built Java-based tooling", p) == [("skill", "Java")]
    assert check("Built go tooling", p) == [("skill", "go")]
    p["skills"] = ["JavaScript"]
    assert check("Built JavaScript tooling", {**p, "experience": [
        {"employer": "A", "title": "B", "bullets": ["Built JavaScript tooling"]}]}) == []  # fmt: skip


def test_fr_tlr_5_unknown_profile_fields_are_not_sources() -> None:
    assert check(
        "Developed a Mars rover.", {"job_description": "Developed a Mars rover."}
    )


def test_fr_tlr_5_url_slash_and_credentials_distinct() -> None:
    projects = [{"title": "G", "url": "https://example.org/atlas"}]
    for url in (
        "https://example.org/atlas/",
        "https://elsewhere.example@example.org/atlas",
    ):
        assert run({"projects": [{"title": "G", "url": url}]}, projects, {}) == [
            Claim("project", url)
        ], url
    ok = {"title": "G", "url": "HTTPS://Example.org/atlas"}
    assert run({"projects": [ok]}, projects, {}) == []


# --- review round 5 (FR-TLR-5) ---


def test_fr_tlr_5_only_allowlisted_source_fields_are_evidence() -> None:
    p = mini({"job_description": "Managed 45 engineers"})
    assert check("Managed 45 engineers", p) != []
    assert run({"skills": ["Kubernetes"]}, [], {"skills": {"Kubernetes": "yes"}}) == [
        Claim("skill", "Kubernetes")
    ]


def test_fr_tlr_5_passive_and_modality_kept() -> None:
    passive = mini({"bullets": ["The engineer was mentored by the students"]})
    assert check("The engineer mentored the students", passive) != []
    assert check("The engineer was mentored by the students", passive) == []
    proposal = mini({"bullets": ["Proposed to reduce latency by 30%"]})
    assert check("Reduced latency by 30%", proposal) != []
    assert check("Proposed to reduce latency by 30%", proposal) == []


def test_fr_tlr_5_quantity_role_unit_and_fractions() -> None:
    baseline = mini({"bullets": ["Raised conversion from a 20% baseline"]})
    assert check("Raised conversion by 20%", baseline) == [("number", "20%")]
    approx = mini({"bullets": ["Cut latency by approximately 30%"]})
    assert check("Cut latency by 30%", approx) == [("number", "30%")]
    assert check("Cut latency by about 30%", approx) == []
    euro = mini({"bullets": ["Saved €30 per user"]})
    assert check("Saved $30 per user", euro) == [("number", "$30")]
    half = mini({"bullets": ["Cut latency by ½ second"]})
    assert check("Cut latency by 1 second", half) == [("number", "1")]
    assert check("Cut latency by ½ second", half) == []


def test_fr_tlr_5_bounded_inflections_only() -> None:
    p = mini({"bullets": ["Designed production systems"]})
    assert check("Designed product systems", p) != []
    assert check("Designed production system", p) == []


def test_fr_tlr_5_dates_one_record_and_direction() -> None:
    two = {"experience": [
        {"employer": "Acme", "title": "Eng", "start": "2020-02", "end": "2020-02",
         "bullets": ["Cut latency"]},
        {"employer": "Acme", "title": "Eng", "start": "2022-02", "end": "2022-02",
         "bullets": ["Cut latency"]},
    ]}  # fmt: skip
    assert kinds(run({"body": "Cut latency in Feb 2020 and in Feb 2022"}, [], two)) == [
        "date"
    ]
    p = mini({"start": "2018-01", "end": "2020-06", "bullets": ["Cut latency"]})
    assert check("Cut latency until 2020", p) == []
    assert check("Cut latency from 2020", p) == [("date", "from 2020")]
    tools = mini({"start": "2023-01", "end": "2024-12", "bullets": ["Building tools"]})
    assert check("From 2023 to 2024 building tools", tools) == []


def test_fr_tlr_5_independent_clauses_may_reorder() -> None:
    p = mini({"bullets": ["Designed databases and wrote tests"]})
    assert check("Wrote tests and designed databases", p) == []


def test_fr_tlr_5_url_port_and_ipv6_exact() -> None:
    projects = [{"title": "G", "url": "https://example.org/a"}]
    port0 = "https://example.org:0/a"
    assert run({"projects": [{"title": "G", "url": port0}]}, projects, {}) == [
        Claim("project", port0)
    ]
    v6 = [{"title": "G", "url": "http://[::1:80]/a"}]
    other = "http://[::1]:80/a"
    assert run({"projects": [{"title": "G", "url": other}]}, v6, {}) == [
        Claim("project", other)
    ]


def test_fr_tlr_5_c_inside_compound_word() -> None:
    p = {"experience": [{"employer": "A", "title": "B",
                         "bullets": ["Built a C-based application"]}]}  # fmt: skip
    assert check("Built a C-based application", p) == [("skill", "C")]


def test_fr_tlr_5_every_problem_reported() -> None:
    p = mini({"bullets": ["Cut latency by 30%"]})
    row = {
        "employer": "Acme",
        "title": "Eng",
        "bullets": ["Cut latency by 90%", {"x": 1}],
    }
    assert run({"experience": [row]}, [], p) == [
        Claim("shape", "bullets"),
        Claim("number", "90%"),
    ]
    widgets = mini({"bullets": ["Built widgets"]})
    body = "Built 999 widgets and managed the treasury"
    assert check(body, widgets) == [("number", "999"), ("prose", body)]


# --- review round 6 (FR-TLR-5) ---


def test_fr_tlr_5_quoted_text_is_checked() -> None:
    assert run({"body": "'Google'"}, [], {}) != []
    assert check(
        "Managed '45' engineers", mini({"bullets": ["Managed engineers"]})
    ) == [("number", "45")]
    assert (
        check("Built Acme's dashboard", mini({"bullets": ["Built Acme's dashboard"]}))
        == []
    )


def test_fr_tlr_5_source_clauses_never_recombine() -> None:
    p = mini({"bullets": ["Audited infrastructure and processed 30 invoices"]})
    assert check("Audited 30 invoices", p) != []
    assert check("Processed 30 invoices", p) == []


def test_fr_tlr_5_counted_entity_direction_and_conditions_kept() -> None:
    teams = mini({"bullets": ["Managed 5 teams of interns"]})
    assert check("Managed 5 interns", teams) != []
    assert check("Managed 5 teams of interns", teams) == []
    assert check(
        "Delivered data from vendors", mini({"bullets": ["Delivered data to vendors"]})
    )
    cond = mini(
        {"bullets": ["Approved budgets only if the supervisor was unavailable"]}
    )
    assert check("Approved budgets", cond) != []


def test_fr_tlr_5_quantity_bounds_ranges_and_signs() -> None:
    assert check("Managed 100+ users", mini({"bullets": ["Managed 100 users"]})) == [
        ("number", "100+")
    ]
    ranged = mini({"bullets": ["Trained 20–30 engineers"]})
    assert check("Trained 30 engineers", ranged) == [("number", "30")]
    assert check("Trained 20-30 engineers", ranged) == []
    assert check(
        "Reduced latency ±30%", mini({"bullets": ["Reduced latency 30%"]})
    ) == [("number", "±30%")]
    counts = mini({"bullets": ["Served 2010 to 2020 requests"]})
    assert check("Served -2010 to 2020 requests", counts) != []


def test_fr_tlr_5_dates_bind_to_their_clause() -> None:
    p = {"experience": [
        {"employer": "A", "title": "B", "start": "2022-01", "end": "2022-12",
         "bullets": ["Built a payments service"]},
        {"employer": "A", "title": "B", "start": "2024-01", "end": "2024-12",
         "bullets": ["Designed a dashboard"]},
    ]}  # fmt: skip
    body = "Built a payments service in 2024 and designed a dashboard"
    assert check(body, p) == [("date", "2024")]
    ok = "Built a payments service in 2022 and designed a dashboard in 2024"
    assert check(ok, p) == []


def test_fr_tlr_5_year_only_dates_by_containment() -> None:
    acme = {"experience": [{"employer": "Acme", "title": "B", "start": "2024-01",
                            "end": "2024-12", "bullets": ["Worked at Acme"]}]}  # fmt: skip
    assert check("Worked at Acme, 2024", acme) == []
    june = {"experience": [{"employer": "Acme", "title": "B", "start": "2024-01",
                            "end": "2024-12",
                            "bullets": ["Benchmarked the app in June 2024"]}]}  # fmt: skip
    assert check("Benchmarked the app in 2024", june) == []
    assert check("Benchmarked the app in 2023", june) != []


def test_fr_tlr_5_evidence_fields_per_record_type() -> None:
    exp = {"experience": [{"employer": "A", "title": "B",
                           "readme_excerpt": "Shipped a compiler"}]}  # fmt: skip
    assert check("Shipped a compiler", exp) != []
    assert check("Earned GPA 4.0", {}, [{"title": "P", "gpa": "4.0"}]) != []


def test_fr_tlr_5_versioned_names_kept() -> None:
    projects = [{"title": "App v1.2"}]
    assert run({"projects": [{"title": "App v12"}]}, projects, {}) == [
        Claim("project", "App v12")
    ]
    assert run({"projects": [{"title": "app V1.2"}]}, projects, {}) == []


def test_fr_tlr_5_unsupported_actor_not_hidden_by_quantity() -> None:
    p = {"experience": [{"employer": "Acme", "title": "B", "start": "2024-01",
                         "end": "2024-12", "bullets": ["Managed 30 engineers"]}]}  # fmt: skip
    claims = check("Managed 90 surgeons", p)
    assert ("number", "90") in claims
    assert any(k != "number" for k, _ in claims)  # surgeons is reported too


def test_fr_tlr_5_tool_relationship_reword_passes() -> None:
    p = {"skills": ["Python"],
         "experience": [{"employer": "Acme", "title": "B", "start": "2024-01",
                         "end": "2024-12", "bullets": ["Built Python tools"]}]}  # fmt: skip
    assert check("Built tools with Python", p) == []
    assert check("Built tools with Rust", p) != []
