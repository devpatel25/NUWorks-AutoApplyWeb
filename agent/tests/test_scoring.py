"""FR-AGT-4: keyword-overlap score between the profile and a posting (spec 5.5)."""

from nuworks_agent.scoring import score_job


def test_fr_agt_4_scores_overlap_and_lists_matched_terms() -> None:
    score, matched = score_job(
        ["Python", "SQL", "React", "Docker"],
        title="Data Engineering Co-op",
        description_html="<p>Write <b>Python</b> and SQL pipelines.</p>",
        qualifications="",
    )
    assert matched == ["Python", "SQL"]
    assert score == 50


def test_fr_agt_4_matches_whole_words_case_insensitively() -> None:
    # "Java" must not match inside "JavaScript"; "C++" and "Node.js" keep their symbols.
    score, matched = score_job(
        ["Java", "C++", "Node.js"],
        title="javascript developer",
        description_html="Experience with c++ and node.js",
        qualifications="",
    )
    assert matched == ["C++", "Node.js"]
    assert score == 67


def test_fr_agt_4_ignores_html_tags_and_reads_qualifications() -> None:
    _, matched = score_job(
        ["div", "Kubernetes"],
        title="SRE",
        description_html='<div class="x">On call</div>',
        qualifications="Kubernetes experience",
    )
    assert matched == ["Kubernetes"]


def test_fr_agt_4_empty_profile_scores_zero() -> None:
    assert score_job([], title="Anything", description_html="", qualifications="") == (
        0,
        [],
    )


def test_fr_agt_4_trims_and_dedupes_terms_case_insensitively() -> None:
    score, matched = score_job(
        [" Python ", "python", "  ", "Go"],
        title="Python developer",
        description_html="",
        qualifications="",
    )
    assert matched == ["Python"]
    assert score == 50
