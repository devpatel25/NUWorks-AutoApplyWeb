"""FR-AGT-5, FR-APR-4, FR-APR-8, FR-TLR-6: D10 wiring. Fakes only: no network, no NUworks, no claude."""

import base64
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from nuworks_agent import api
from nuworks_agent.session import SessionExpired
from nuworks_agent.submit import SubmitResult, Uploaded
from nuworks_agent.wire import (
    DryRunClient,
    DryRunState,
    LocalState,
    ReportingClient,
    StorageUploader,
    make_submit,
    make_tailor,
    recover_stuck,
    replay_unsent,
)

UID = "11111111-1111-4111-8111-111111111111"
AID = "22222222-2222-4222-8222-222222222222"
JOB = "0000000000000000000000000000a001"


@pytest.fixture(autouse=True)
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path / "home"))


def jwt(sub: str = UID) -> str:
    b = base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).rstrip(b"=")
    return f"h.{b.decode()}.s"


@dataclass
class FakeApi:
    calls: list[tuple[Any, ...]] = field(default_factory=list)
    fail_status: Exception | None = None

    def config(self) -> dict[str, Any]:
        return {
            "profile": {"contact": {"name": "A"}},
            "projects": [{"title": "P"}],
            "profile_version": 3,
            "search_config": {},
        }

    def session(self) -> dict[str, Any]:
        return {"access_token": jwt(), "expires_at": "2026-12-13T00:00:00Z"}

    def register_document(self, *a: Any) -> str:
        self.calls.append(("register", *a))
        return "doc-id"

    def report_status(
        self, app_id: str, status: str, reason: str | None = None
    ) -> None:
        if self.fail_status:
            raise self.fail_status
        self.calls.append(("status", app_id, status, reason))

    def record_uploads(self, *a: Any) -> None:
        self.calls.append(("uploads", *a))

    def work(self) -> dict[str, Any]:
        return {"applications": []}

    def heartbeat(self, **k: Any) -> None:
        self.calls.append(("beat", k))


@dataclass
class FakeNw:
    applied: bool = False
    calls: list[str] = field(default_factory=list)

    def job_detail(self, job_id: str) -> dict[str, Any]:
        self.calls.append("detail")
        return {"job_title": "Dev", "job_desc": "<b>Build</b>", "applied": self.applied}


def test_fr_agt_5_storage_upload_uses_session_jwt_and_own_prefix() -> None:
    seen: list[tuple[str, str, dict[str, str], bytes | None]] = []

    def transport(
        m: str, u: str, h: dict[str, str], b: bytes | None
    ) -> tuple[int, bytes]:
        seen.append((m, u, h, b))
        return 200, b"{}"

    up = StorageUploader(FakeApi(), "https://x.supabase.co", "anon", transport)
    path = up.upload_pdf(AID, b"%PDF")
    assert path == f"{UID}/{AID}/resume.pdf"
    m, u, h, b = seen[0]
    assert (m, b) == ("POST", b"%PDF")
    assert u == f"https://x.supabase.co/storage/v1/object/resumes/{path}"
    assert h["Authorization"] == f"Bearer {jwt()}" and h["x-upsert"] == "true"
    assert h["apikey"] == "anon"


def test_fr_agt_5_storage_failure_is_an_api_error_without_the_token() -> None:
    up = StorageUploader(
        FakeApi(), "https://x.supabase.co", "anon", lambda *a: (403, b"no")
    )
    with pytest.raises(api.ApiError) as e:
        up.upload_pdf(AID, b"x")
    assert jwt() not in str(e.value)


def test_fr_agt_5_storage_refuses_plain_http_remote() -> None:
    with pytest.raises(ValueError):
        StorageUploader(FakeApi(), "http://evil.example", "anon", lambda *a: (200, b""))


class Uploader:
    def __init__(self) -> None:
        self.pdfs: list[bytes] = []

    def upload_pdf(self, app_id: str, pdf: bytes) -> str:
        self.pdfs.append(pdf)
        return f"{UID}/{app_id}/resume.pdf"


def tailor_app(**kw: Any) -> dict[str, Any]:
    return {
        "id": AID,
        "nuworks_job_id": JOB,
        "status": "tailoring",
        "documents": [],
        **kw,
    }


def test_fr_tlr_6_tailor_generates_renders_uploads_and_registers_v1() -> None:
    a, up, prompts = FakeApi(), Uploader(), []

    def gen(profile: Any, projects: Any, job: Any, note: str | None) -> dict[str, Any]:
        prompts.append((job, note))
        return {"contact": {"name": "A"}}

    t = make_tailor(
        client=a,
        nw=FakeNw(),
        generate=gen,
        render=lambda c, t="": (b"%PDF", c),
        uploader=up,
    )
    t(tailor_app())
    assert prompts[0][0]["title"] == "Dev" and "<" not in prompts[0][0]["description"]
    assert up.pdfs == [b"%PDF"]
    reg = next(c for c in a.calls if c[0] == "register")
    assert reg[1:] == (
        AID,
        "resume",
        {"contact": {"name": "A"}},
        f"{UID}/{AID}/resume.pdf",
        1,
        3,
    )
    assert Path.home() and True


def test_fr_tlr_7_redo_passes_the_note_and_bumps_the_version() -> None:
    a, notes = FakeApi(), []
    doc = {
        "doc_type": "resume",
        "version": 2,
        "pending_request": "redo",
        "redo_note": "shorter",
    }

    def gen(p: Any, pr: Any, job: Any, note: str | None) -> dict[str, Any]:
        notes.append(note)
        return {"contact": {"name": "A"}}

    t = make_tailor(
        client=a,
        nw=FakeNw(),
        generate=gen,
        render=lambda c, t="": (b"x", c),
        uploader=Uploader(),
    )
    t(tailor_app(documents=[doc]))
    assert notes == ["shorter"]
    assert next(c for c in a.calls if c[0] == "register")[5] == 3


def test_fr_tlr_7_edit_rerenders_the_edited_content_without_claude() -> None:
    a, rendered = FakeApi(), []
    edited = {"contact": {"name": "Edited"}}
    doc = {
        "doc_type": "resume",
        "version": 1,
        "pending_request": "edit",
        "content_json": edited,
    }

    def gen(*_: Any) -> dict[str, Any]:
        raise AssertionError("claude must not run for an edit")

    def render(c: dict[str, Any], t: str = "") -> tuple[bytes, dict[str, Any]]:
        rendered.append(c)
        return b"x", c

    t = make_tailor(
        client=a, nw=FakeNw(), generate=gen, render=render, uploader=Uploader()
    )
    t(tailor_app(documents=[doc]))
    assert rendered == [edited]
    assert next(c for c in a.calls if c[0] == "register")[3] == edited


def approved_app(**kw: Any) -> dict[str, Any]:
    return {
        "id": AID,
        "nuworks_job_id": JOB,
        "status": "approved",
        "approved_versions": {"resume": 1},
        "documents": [
            {
                "doc_type": "resume",
                "version": 1,
                "pending_request": "none",
                "content_json": {"contact": {"name": "A"}},
            }
        ],
        **kw,
    }


def test_fr_agt_5_submit_builds_input_tracks_uploads_and_marks_inflight() -> None:
    state, got, pdfs = LocalState(), [], []

    def fake_submit(nw: Any, inp: Any) -> SubmitResult:
        got.append(inp)
        pdfs.append(inp.resume_pdf.read_bytes())
        return SubmitResult("submitted", None, False, ("new",), ("old",))

    state.add_uploaded(AID + "x", ("old",))
    s = make_submit(
        nw=FakeNw(),
        state=state,
        render=lambda c, t="": (b"%PDF", c),
        submit_fn=fake_submit,
    )
    res = s(approved_app())
    inp = got[0]
    assert inp.application_id == AID and inp.nuworks_job_id == JOB
    assert dict(inp.approved_versions) == {"resume": 1}
    assert [(d.doc_type, d.version, d.pending_request) for d in inp.documents] == [
        ("resume", 1, "none")
    ]
    assert [t.nuworks_document_id for t in inp.tracked] == ["old"]
    assert pdfs == [b"%PDF"] and not inp.resume_pdf.exists()  # removed after submit
    assert res.status == "submitted"
    assert [t.nuworks_document_id for t in LocalState().tracked()] == ["new"]


def test_fr_agt_5_session_expiry_keeps_partial_deletes_in_local_state() -> None:
    state = LocalState()
    state.add_uploaded("other", ("old",))

    def fake_submit(nw: Any, inp: Any) -> SubmitResult:
        e = SessionExpired()
        e.deleted_ids = ("old",)  # type: ignore[attr-defined]
        e.uploaded_ids = ()  # type: ignore[attr-defined]
        raise e

    s = make_submit(
        nw=FakeNw(),
        state=state,
        render=lambda c, t="": (b"x", c),
        submit_fn=fake_submit,
    )
    with pytest.raises(SessionExpired):
        s(approved_app())
    assert LocalState().tracked() == []


def test_fr_apr_8_reporting_client_clears_inflight_only_after_the_final_report() -> (
    None
):
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FakeApi()
    c = ReportingClient(a, state)
    a.fail_status = api.ApiError("status failed (502)")
    with pytest.raises(api.ApiError):
        c.report_status(AID, "submitted")
    assert LocalState().inflight() == {AID: JOB}
    a.fail_status = None
    c.report_status(AID, "submitted")
    assert LocalState().inflight() == {}


def test_fr_apr_6_recovery_reports_submitted_when_nuworks_says_applied() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FakeApi()
    recover_stuck(ReportingClient(a, state), FakeNw(applied=True), state)
    assert ("status", AID, "submitted", None) in a.calls
    assert LocalState().inflight() == {}


def test_fr_apr_6_recovery_fails_not_resubmits_when_not_applied() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a, nw = FakeApi(), FakeNw(applied=False)
    recover_stuck(ReportingClient(a, state), nw, state)
    (call,) = [c for c in a.calls if c[0] == "status"]
    assert call[2] == "failed" and call[3]
    assert nw.calls == ["detail"]  # looked, never applied or uploaded
    assert LocalState().inflight() == {}


def test_fr_apr_6_recovery_drops_the_marker_on_409_and_keeps_it_on_a_blip() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FakeApi(fail_status=api.ApiError("status failed (502)"))
    recover_stuck(ReportingClient(a, state), FakeNw(), state)
    assert LocalState().inflight() == {AID: JOB}
    a.fail_status = api.Conflict("status failed (409)")
    recover_stuck(ReportingClient(a, state), FakeNw(), state)
    assert LocalState().inflight() == {}


def test_fr_agt_5_session_expiry_error_carries_the_ids_from_submit_application() -> (
    None
):
    from nuworks_agent.doc_cap import TrackedUpload
    from nuworks_agent.submit import DocState, SubmitInput, submit_application

    class Nw:
        def job_detail(self, j: str) -> dict[str, Any]:
            return {"resume_mode": "online", "documents_required": [], "applied": False}

        def can_apply(self, j: str) -> bool:
            return True

        def document_counts(self) -> tuple[int, int]:
            return 20, 20

        def upload_resume(self, pdf: Path, label: str) -> Uploaded:
            raise SessionExpired()

        def delete_document(self, i: str) -> None: ...

        def apply(self, j: str, f: str) -> None: ...

    inp = SubmitInput(
        AID,
        JOB,
        {"resume": 1},
        [DocState("resume", 1, "none")],
        Path("x.pdf"),
        [TrackedUpload("old", "other", False)],
    )
    with pytest.raises(SessionExpired) as e:
        submit_application(Nw(), inp)
    assert e.value.deleted_ids == ("old",)  # type: ignore[attr-defined]


def test_fr_apr_6_recovery_keeps_the_mark_when_nuworks_errors() -> None:
    from nuworks_agent.submit import NuworksError

    class Down(FakeNw):
        def job_detail(self, job_id: str) -> dict[str, Any]:
            raise NuworksError("timeout")

    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FakeApi()
    recover_stuck(ReportingClient(a, state), Down(), state)  # must not raise
    assert LocalState().inflight() == {AID: JOB} and a.calls == []


def test_fr_agt_5_corrupt_state_is_moved_aside_with_a_warning(
    capsys: pytest.CaptureFixture[str],
) -> None:
    from nuworks_agent import session

    session.write_private_json("work_state.json", {"tracked": "oops"})
    (session.config_dir() / "work_state.json").write_text("{not json")
    assert LocalState().tracked() == []
    assert (session.config_dir() / "work_state.json.bak").read_text() == "{not json"
    assert "work_state.json" in capsys.readouterr().err
    LocalState().set_inflight(AID, JOB)  # writing works again
    assert LocalState().inflight() == {AID: JOB}


def test_fr_agt_5_any_exception_from_submit_keeps_partial_ids() -> None:
    from nuworks_agent.doc_cap import TrackedUpload
    from nuworks_agent.submit import DocState, SubmitInput, submit_application

    class Nw:
        def job_detail(self, j: str) -> dict[str, Any]:
            return {"resume_mode": "online", "documents_required": [], "applied": False}

        def can_apply(self, j: str) -> bool:
            return True

        def document_counts(self) -> tuple[int, int]:
            return 20, 20

        def upload_resume(self, pdf: Path, label: str) -> Uploaded:
            raise TimeoutError("playwright")

        def delete_document(self, i: str) -> None: ...

        def apply(self, j: str, f: str) -> None: ...

    inp = SubmitInput(
        AID,
        JOB,
        {"resume": 1},
        [DocState("resume", 1, "none")],
        Path("x.pdf"),
        [TrackedUpload("old", "other", False)],
    )
    with pytest.raises(TimeoutError) as e:
        submit_application(Nw(), inp)
    assert e.value.deleted_ids == ("old",)  # type: ignore[attr-defined]


def test_fr_agt_5_make_submit_applies_partial_ids_for_any_exception() -> None:
    state = LocalState()
    state.add_uploaded("other", ("old",))

    def boom(nw: Any, inp: Any) -> SubmitResult:
        e = TimeoutError("playwright")
        e.deleted_ids = ("old",)  # type: ignore[attr-defined]
        raise e

    s = make_submit(
        nw=FakeNw(), state=state, render=lambda c, t="": (b"x", c), submit_fn=boom
    )
    with pytest.raises(TimeoutError):
        s(approved_app())
    assert LocalState().tracked() == []


def test_a02_pdf_is_private_while_it_exists() -> None:
    modes: list[int] = []

    def fake_submit(nw: Any, inp: Any) -> SubmitResult:
        modes.append(inp.resume_pdf.stat().st_mode & 0o777)
        return SubmitResult("submitted")

    s = make_submit(
        nw=FakeNw(),
        state=LocalState(),
        render=lambda c, t="": (b"x", c),
        submit_fn=fake_submit,
    )
    s(approved_app())
    assert modes == [0o600]


def test_fr_apr_8_inflight_is_marked_even_if_the_submitting_report_raises() -> None:
    a = FakeApi(fail_status=api.ApiError("status failed (502)"))
    a.work = lambda: {  # type: ignore[method-assign]
        "applications": [{"id": AID, "nuworks_job_id": JOB, "status": "approved"}]
    }
    c = ReportingClient(a, LocalState())
    c.work()
    with pytest.raises(api.ApiError):
        c.report_status(AID, "submitting")
    assert LocalState().inflight() == {AID: JOB}


def test_fr_apr_6_dry_run_client_never_writes_to_the_app() -> None:
    a, said = FakeApi(), []
    c = DryRunClient(a, said.append)
    c.report_status(AID, "submitted")
    c.record_uploads(AID, ("n",), ("o",))
    c.heartbeat(last_scrape_at=None, nuworks_session="expired")
    assert a.calls == [] and len(said) == 3


def test_fr_apr_6_dry_run_state_never_persists_inflight_but_tracks_uploads() -> None:
    st = DryRunState()
    st.set_inflight(AID, JOB)
    assert st.inflight() == {} and LocalState().inflight() == {}
    st.apply(AID, ("n",), ())
    assert [t.nuworks_document_id for t in LocalState().tracked()] == ["n"]


class FlakyApi(FakeApi):
    """Fails record_uploads / report_status with `fail` while it is set."""

    fail: Exception | None = None

    def record_uploads(self, *a: Any) -> None:
        if self.fail:
            raise self.fail
        super().record_uploads(*a)

    def report_status(
        self, app_id: str, status: str, reason: str | None = None
    ) -> None:
        if self.fail:
            raise self.fail
        super().report_status(app_id, status, reason)


def test_fr_apr_8_unreported_final_status_survives_a_restart() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FlakyApi()
    a.fail = api.ApiError("status failed (502)")
    with pytest.raises(api.ApiError):
        ReportingClient(a, state).report_status(AID, "failed", "real reason")
    # restart: new process, new objects, healthy app
    a2, state2 = FlakyApi(), LocalState()
    replay_unsent(ReportingClient(a2, state2), state2)
    assert a2.calls == [("status", AID, "failed", "real reason")]
    assert LocalState().unsent() == [] and LocalState().inflight() == {}


def test_fr_apr_8_unreported_uploads_survive_a_restart() -> None:
    a = FlakyApi()
    a.fail = api.ApiError("uploads failed (502)")
    with pytest.raises(api.ApiError):
        ReportingClient(a, LocalState()).record_uploads(AID, ("n1",), ("o1",))
    a2, state2 = FlakyApi(), LocalState()
    replay_unsent(ReportingClient(a2, state2), state2)
    assert a2.calls == [("uploads", AID, ("n1",), ("o1",))]
    assert LocalState().unsent() == []


def test_fr_apr_8_retry_in_session_neither_duplicates_nor_lingers() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FlakyApi()
    c = ReportingClient(a, state)
    a.fail = api.ApiError("502")
    for _ in range(2):
        with pytest.raises(api.ApiError):
            c.report_status(AID, "submitted")
    assert len(LocalState().unsent()) == 1
    a.fail = None
    c.report_status(AID, "submitted")
    assert LocalState().unsent() == []


def test_fr_apr_8_only_submit_phase_reports_are_persisted() -> None:
    a = FlakyApi()
    a.fail = api.ApiError("502")
    c = ReportingClient(a, LocalState())
    for status in ("pending_approval", "failed"):  # no inflight mark: tailoring phase
        with pytest.raises(api.ApiError):
            c.report_status(AID, status, "r" if status == "failed" else None)
    assert LocalState().unsent() == []


def test_fr_apr_8_replay_drops_a_409_and_keeps_a_blip() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FlakyApi()
    a.fail = api.ApiError("502")
    with pytest.raises(api.ApiError):
        ReportingClient(a, state).report_status(AID, "submitted")
    replay_unsent(ReportingClient(a, state), state)  # still down
    assert len(LocalState().unsent()) == 1
    a.fail = api.Conflict("409")
    replay_unsent(ReportingClient(a, state), state)  # app moved on
    assert LocalState().unsent() == []


def test_fr_apr_8_replay_stops_a_failing_app_but_not_the_others() -> None:
    state = LocalState()
    other = "33333333-3333-4333-8333-333333333333"
    state.add_unsent(AID, "uploads", [["n"], []])
    state.add_unsent(AID, "status", ["submitted", None])
    state.add_unsent(other, "status", ["failed", "x"])
    sent: list[tuple[Any, ...]] = []

    class Half(FlakyApi):
        def record_uploads(self, *args: Any) -> None:
            if args[0] == AID:
                raise api.ApiError("502")
            sent.append(args)

        def report_status(
            self, app_id: str, status: str, reason: str | None = None
        ) -> None:
            sent.append((app_id, status, reason))

    replay_unsent(ReportingClient(Half(), state), state)
    assert sent == [
        (other, "failed", "x")
    ]  # AID's status was not sent before its uploads
    assert [u["kind"] for u in LocalState().unsent()] == ["uploads", "status"]


def test_fr_apr_8_dry_run_state_persists_no_unsent() -> None:
    st = DryRunState()
    st.add_unsent(AID, "status", ["submitted", None])
    assert st.unsent() == [] and LocalState().unsent() == []


def test_fr_apr_8_a_401_keeps_the_report_for_after_re_pairing() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    a = FlakyApi()
    a.fail = api.Unauthorized("revoked")
    with pytest.raises(api.Unauthorized):
        ReportingClient(a, state).report_status(AID, "submitted")
    assert len(LocalState().unsent()) == 1


def test_fr_apr_8_replay_keeps_everything_and_re_raises_on_a_401() -> None:
    state = LocalState()
    state.set_inflight(AID, JOB)
    state.add_unsent(AID, "uploads", [["n"], []])
    state.add_unsent(AID, "status", ["submitted", None])
    a = FlakyApi()
    a.fail = api.Unauthorized("revoked")
    with pytest.raises(api.Unauthorized):
        replay_unsent(ReportingClient(a, state), state)
    assert len(LocalState().unsent()) == 2


def test_fr_tlr_4_tailor_passes_the_generator_an_agent_named_profile() -> None:
    a, seen = FakeApi(), []
    a.config = lambda: {  # type: ignore[method-assign]
        "profile": {"contact": {"full_name": "Ada"}},
        "projects": [],
        "profile_version": 1,
    }

    def gen(profile: Any, projects: Any, job: Any, note: str | None) -> dict[str, Any]:
        seen.append(profile)
        return {"contact": {"name": "A"}}

    make_tailor(
        client=a,
        nw=FakeNw(),
        generate=gen,
        render=lambda c, t="": (b"x", c),
        uploader=Uploader(),
    )(tailor_app())
    assert seen == [{"contact": {"name": "Ada"}}]


def test_fr_tlr_4_render_gets_the_job_title_on_tailor_edit_and_submit() -> None:
    titles: list[str] = []

    def render(c: dict[str, Any], t: str = "") -> tuple[bytes, dict[str, Any]]:
        titles.append(t)
        return b"x", c

    def gen(*_: Any) -> dict[str, Any]:
        return {"contact": {"name": "A"}}

    doc = {
        "doc_type": "resume",
        "version": 1,
        "pending_request": "edit",
        "content_json": {"contact": {"name": "E"}},
    }
    mk = lambda: make_tailor(
        client=FakeApi(), nw=FakeNw(), generate=gen, render=render, uploader=Uploader()
    )
    mk()(tailor_app())
    mk()(tailor_app(documents=[doc]))
    make_submit(
        nw=FakeNw(),
        state=LocalState(),
        render=render,
        submit_fn=lambda nw, inp: SubmitResult("submitted", None, False, (), ()),
    )(approved_app())
    assert titles == ["Dev", "Dev", "Dev"]


def test_fr_tlr_4_title_lookup_failure_renders_without_headline() -> None:
    titles: list[str] = []

    class Nw(FakeNw):
        def job_detail(self, job_id: str) -> dict[str, Any]:
            raise RuntimeError("nuworks down")

    s = make_submit(
        nw=Nw(),
        state=LocalState(),
        render=lambda c, t="": (titles.append(t) or b"x", c),
        submit_fn=lambda nw, inp: SubmitResult("submitted", None, False, (), ()),
    )
    s(approved_app())
    assert titles == [""]


def test_fr_tlr_6_registers_the_trimmed_content_that_the_pdf_was_rendered_from() -> (
    None
):
    a = FakeApi()
    full = {"contact": {"name": "A"}, "experience": [{"bullets": ["1", "2", "3", "4"]}]}
    trimmed = {"contact": {"name": "A"}, "experience": [{"bullets": ["1", "2", "3"]}]}
    t = make_tailor(
        client=a,
        nw=FakeNw(),
        generate=lambda *_: full,
        render=lambda c, t="": (b"x", trimmed),
        uploader=Uploader(),
    )
    t(tailor_app())
    assert next(c for c in a.calls if c[0] == "register")[3] == trimmed
