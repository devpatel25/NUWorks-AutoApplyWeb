"""FR-AGT-5 FR-APR-6: real Playwright Nuworks adapter, driven by a fake page. Never real NUworks."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, Self

import pytest
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from nuworks_agent.doc_cap import TrackedUpload
from nuworks_agent.playwright_nuworks import PlaywrightNuworks
from nuworks_agent.session import HOST, SessionExpired
from nuworks_agent.submit import (
    DocState,
    NuworksError,
    SubmitInput,
    Uploaded,
    submit_application,
)

FIX = Path(__file__).parent / "fixtures"
JOB = "0000000000000000000000000000a001"
SECRET = "Basic c2VjcmV0LXRlc3QtdmFsdWU="  # synthetic, never a real header
DOCS = "/api/v2/student/documents?all=1&json_mode=raw"
APPLY_BTN = ("role", "button", "apply")
DIALOG = ("role", "dialog", None)
NOT_ELIGIBLE = ("text", "don't qualify for this job", None)


def fx(name: str) -> dict[str, Any]:
    return json.loads((FIX / name).read_text())  # type: ignore[no-any-return]


class FakeResp:
    def __init__(self, data: Any, status: int = 200) -> None:
        self.status, self._data = status, data
        self.url = f"https://{HOST}/api/v3/files/chunk-file-upload"

    def json(self) -> Any:
        return self._data


class FakeLocator:
    def __init__(self, page: "FakePage", key: tuple[Any, ...]) -> None:
        self.page, self.key = page, key

    @property
    def first(self) -> "FakeLocator":
        return self

    def count(self) -> int:
        return 1 if self.key in self.page.present else 0

    def wait_for(self, state: str = "visible", timeout: float | None = None) -> None:
        if self.key not in self.page.present:
            raise PlaywrightTimeoutError(f"timeout waiting for {self.key}")

    def click(self) -> None:
        self.page.clicks.append(self.key)
        if self.key == APPLY_BTN and self.page.modal_opens:
            self.page.present.add(DIALOG)

    def fill(self, value: str) -> None:
        self.page.filled[self.key] = value

    def set_input_files(self, path: str) -> None:
        self.page.files.append(path)


class _Expect:
    def __init__(self, page: "FakePage") -> None:
        self.page = page
        self.value: FakeResp = FakeResp(None)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *a: object) -> None:
        self.value = self.page.chunk_response


class FakePage:
    def __init__(self) -> None:
        self.url = f"https://{HOST}/students/app/jobs/search"
        self.present: set[tuple[Any, ...]] = {APPLY_BTN}
        self.modal_opens = True
        self.clicks: list[tuple[Any, ...]] = []
        self.filled: dict[tuple[Any, ...], str] = {}
        self.files: list[str] = []
        self.visited: list[str] = []
        self.calls: list[dict[str, Any]] = []
        self.api: dict[tuple[str, str], Any] = {}
        self.chunk_response = FakeResp(fx("submit_chunk_upload_response.json"))
        self._on_request: Callable[[Any], None] | None = None

    # --- Playwright surface used by the adapter
    def on(self, event: str, cb: Callable[[Any], None]) -> None:
        assert event == "request"
        self._on_request = cb

    def goto(self, url: str) -> None:
        self.visited.append(url)
        self.url = url

    def get_by_role(self, role: str, name: str | None = None) -> FakeLocator:
        return FakeLocator(self, ("role", role, name))

    def get_by_text(self, text: str) -> FakeLocator:
        return FakeLocator(self, ("text", text, None))

    def locator(self, css: str) -> FakeLocator:
        return FakeLocator(self, ("css", css, None))

    def expect_response(self, pred: Callable[[Any], bool]) -> _Expect:
        return _Expect(self)

    def evaluate(self, js: str, arg: dict[str, Any]) -> dict[str, Any]:
        self.calls.append(arg)
        key = (arg["method"], arg["url"].removeprefix(f"https://{HOST}"))
        h = self.api.get(key, (404, {}))
        if isinstance(h, list):
            h = h.pop(0) if len(h) > 1 else h[0]
        status, body = h
        text = body if isinstance(body, str) else json.dumps(body)
        return {"status": status, "url": arg["url"], "text": text}

    # --- test helpers
    def emit_request(self, url: str, headers: dict[str, str]) -> None:
        assert self._on_request

        class Req:
            pass

        r = Req()
        r.url, r.headers = url, headers  # type: ignore[attr-defined]
        self._on_request(r)


def make(page: FakePage | None = None, **kw: Any) -> tuple[PlaywrightNuworks, FakePage]:
    page = page or FakePage()
    return PlaywrightNuworks(page, sleep=lambda s: None, **kw), page


def test_job_detail_reads_json_with_student_header_and_no_auth_yet() -> None:
    nw, page = make()
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (
        200,
        fx("job_detail_qualified_empty.json"),
    )
    assert nw.job_detail(JOB)["applied"] is False
    assert page.calls[0]["headers"]["x-requested-system-user"] == "students"
    assert "authorization" not in page.calls[0]["headers"]


def test_basic_header_is_read_from_page_requests_and_sent_on_apply() -> None:
    nw, page = make()
    page.emit_request(
        f"https://{HOST}/api/v3/student-activity", {"authorization": SECRET}
    )
    page.api[("POST", "/api/v3/jobresumes")] = (
        200,
        fx("submit_jobresumes_response.json"),
    )
    nw.apply(JOB, "0000000000000000000000000000b001")
    call = page.calls[-1]
    assert call["headers"]["authorization"] == SECRET
    assert json.loads(call["body"]) == {
        "position": JOB,
        "resume": "0000000000000000000000000000b001",
    }


def test_header_from_other_host_is_ignored_and_apply_without_it_fails() -> None:
    nw, page = make()
    page.emit_request("https://evil.example/api/v3/x", {"authorization": SECRET})
    with pytest.raises(NuworksError) as e:
        nw.apply(JOB, "f")
    assert SECRET not in str(e.value)
    assert not page.calls  # nothing sent without the header


def test_apply_error_status_is_readable_and_leaks_no_header() -> None:
    nw, page = make()
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    page.api[("POST", "/api/v3/jobresumes")] = (422, {"message": "nope"})
    with pytest.raises(NuworksError) as e:
        nw.apply(JOB, "f")
    assert (
        "422" in str(e.value)
        and SECRET not in str(e.value)
        and "secret" not in repr(nw).lower()
    )


@pytest.mark.parametrize("status", [401, 403])
def test_auth_status_is_session_expired(status: int) -> None:
    nw, page = make()
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (status, {})
    with pytest.raises(SessionExpired):
        nw.job_detail(JOB)


def test_redirect_to_login_is_session_expired() -> None:
    nw, page = make()

    def evaluate(js: str, arg: dict[str, Any]) -> dict[str, Any]:
        return {
            "status": 200,
            "url": "https://login.microsoftonline.com/x",
            "text": "<html>",
        }

    page.evaluate = evaluate  # type: ignore[method-assign]
    with pytest.raises(SessionExpired):
        nw.job_detail(JOB)


def test_can_apply_true_when_modal_opens_and_stays_open() -> None:
    nw, page = make()
    assert nw.can_apply(JOB) is True
    assert page.visited == [f"https://{HOST}/students/app/jobs/detail/{JOB}"]
    assert APPLY_BTN in page.clicks


def test_can_apply_false_on_qualification_block_without_clicking() -> None:
    nw, page = make()
    page.present.add(NOT_ELIGIBLE)
    assert nw.can_apply(JOB) is False
    assert page.clicks == []


def test_can_apply_false_when_modal_does_not_open() -> None:
    nw, page = make()
    page.modal_opens = False
    assert nw.can_apply(JOB) is False


def test_can_apply_missing_apply_button_is_a_readable_error() -> None:
    nw, page = make()
    page.present.clear()
    with pytest.raises(NuworksError, match="Apply button"):
        nw.can_apply(JOB)


def test_can_apply_login_redirect_is_session_expired() -> None:
    nw, page = make()
    page.goto = lambda url: setattr(page, "url", "https://login.microsoftonline.com/x")  # type: ignore[method-assign]
    with pytest.raises(SessionExpired):
        nw.can_apply(JOB)


def test_document_counts_from_documents_list() -> None:
    nw, page = make()
    page.api[("GET", DOCS)] = (200, fx("submit_documents_list.json"))
    assert nw.document_counts() == (1, 20)


def _upload_ready(page: FakePage, conversion: list[Any]) -> None:
    page.present |= {DIALOG}
    page.api[("GET", DOCS)] = (200, fx("submit_documents_list.json"))
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = conversion


def test_upload_uses_ui_reads_chunk_file_id_and_waits_for_conversion(
    tmp_path: Path,
) -> None:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "processing"), (200, '"complete"')])
    up = nw.upload_resume(pdf, "Agent Resume")
    assert up == Uploaded(
        file_id="0000000000000000000000000000b001", student_document_id="7001"
    )
    assert page.files == [str(pdf)]
    assert page.filled[("role", "textbox", "Label")] == "Agent Resume"
    assert ("role", "button", "Save") in page.clicks
    polls = [c for c in page.calls if c["url"].endswith("conversion-status")]
    assert len(polls) == 2


def test_upload_conversion_timeout_is_a_readable_error(tmp_path: Path) -> None:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    ticks = iter(range(0, 1000, 10))
    nw, page = make(clock=lambda: float(next(ticks)), convert_timeout_s=30)
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "processing")])
    with pytest.raises(NuworksError, match="conversion"):
        nw.upload_resume(pdf, "Agent Resume")


def test_upload_without_open_modal_fails_before_touching_ui(tmp_path: Path) -> None:
    nw, page = make()
    with pytest.raises(NuworksError, match="modal"):
        nw.upload_resume(tmp_path / "r.pdf", "x")
    assert page.clicks == [] and page.files == []


def test_delete_calls_state_changing_get_then_verifies_gone() -> None:
    nw, page = make()
    gone = {"metadata": {"maxDocumentsAllowed": 20}, "models": []}
    page.api[("GET", "/students/index.php?s=resume&ss=resumes&mode=del&id=7001")] = (
        200,
        "<html>",
    )
    page.api[("GET", DOCS)] = (200, gone)
    nw.delete_document("7001")
    assert (
        page.calls[0]["method"] == "GET" and "mode=del&id=7001" in page.calls[0]["url"]
    )


def test_delete_that_leaves_the_document_is_an_error() -> None:
    nw, page = make()
    page.api[("GET", "/students/index.php?s=resume&ss=resumes&mode=del&id=7001")] = (
        200,
        "<html>",
    )
    page.api[("GET", DOCS)] = (
        200,
        fx("submit_documents_list.json"),
    )  # 7001 still there
    with pytest.raises(NuworksError, match="still"):
        nw.delete_document("7001")


@pytest.mark.parametrize("bad", ["", "7001&mode=def", "../x", "7 001"])
def test_delete_rejects_non_numeric_ids_without_a_call(bad: str) -> None:
    nw, page = make()
    with pytest.raises(NuworksError):
        nw.delete_document(bad)
    assert not page.calls


def test_full_submit_at_cap_deletes_only_tracked_then_applies(tmp_path: Path) -> None:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    ticks = iter(range(10_000))
    nw, page = make(clock=lambda: float(next(ticks)))
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    full = {
        "metadata": {"maxDocumentsAllowed": 2},
        "models": [{"student_document_id": "7001"}, {"student_document_id": "9"}],
    }
    after_delete = {
        "metadata": {"maxDocumentsAllowed": 2},
        "models": [{"student_document_id": "9"}],
    }
    after_upload = fx("submit_documents_list.json")
    after_upload["models"][0]["document_label"] = (
        "Resume app-1"  # label submit_application picks
    )
    page.api[("GET", DOCS)] = [
        (200, full),  # counts
        (200, after_delete),  # delete verify
        (200, after_upload),  # find uploaded by label
    ]
    page.api[("GET", "/students/index.php?s=resume&ss=resumes&mode=del&id=7001")] = (
        200,
        "<html>",
    )
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = (
        200,
        "complete",
    )
    page.api[("POST", "/api/v3/jobresumes")] = (
        200,
        fx("submit_jobresumes_response.json"),
    )
    detail = fx("job_detail_qualified_empty.json")
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = [
        (200, detail),
        (200, detail | {"applied": True}),
    ]
    inp = SubmitInput(
        application_id="app-1",
        nuworks_job_id=JOB,
        approved_versions={"resume": 1},
        documents=[DocState("resume", 1, "none")],
        resume_pdf=pdf,
        tracked=[TrackedUpload("7001", "app-0", False)],
    )
    res = submit_application(nw, inp)
    assert res.status == "submitted", res.failure_reason
    assert res.deleted_ids == ("7001",)


# --- dry run: everything except delete and the final POST
def _dry_inp(tmp_path: Path) -> SubmitInput:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    return SubmitInput(
        application_id="app-1",
        nuworks_job_id=JOB,
        approved_versions={"resume": 1},
        documents=[DocState("resume", 1, "none")],
        resume_pdf=pdf,
        tracked=[TrackedUpload("7001", "app-0", False)],
    )


def _dry_page() -> tuple[PlaywrightNuworks, FakePage, list[str]]:
    ticks = iter(range(10_000))
    lines: list[str] = []
    nw, page = make(clock=lambda: float(next(ticks)), dry_run=True, report=lines.append)
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    full = {
        "metadata": {"maxDocumentsAllowed": 2},
        "models": [{"student_document_id": "7001"}, {"student_document_id": "9"}],
    }
    up = fx("submit_documents_list.json")
    up["models"][0]["document_label"] = "Resume app-1"
    page.api[("GET", DOCS)] = [(200, full), (200, up)]
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = (
        200,
        "complete",
    )
    detail = fx("job_detail_qualified_empty.json")
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (200, detail)
    return nw, page, lines


def test_dry_run_never_deletes_or_posts_but_uploads_and_cancels(tmp_path: Path) -> None:
    nw, page, _lines = _dry_page()
    res = submit_application(nw, _dry_inp(tmp_path))
    assert res.status == "failed" and res.failure_reason == "dry run"
    urls = [(c["method"], c["url"]) for c in page.calls]
    assert not any("mode=del" in u for _, u in urls)
    assert not any(m == "POST" for m, _ in urls)
    assert ("role", "button", "Cancel") in page.clicks
    assert page.files  # upload + conversion did run
    assert res.uploaded_ids  # so the caller can track the leftover document


def test_dry_run_reports_exact_ids_it_would_delete_and_would_submit(
    tmp_path: Path,
) -> None:
    nw, _, lines = _dry_page()
    submit_application(nw, _dry_inp(tmp_path))
    text = "\n".join(lines)
    assert "would delete 7001" in text
    assert f"would submit job {JOB}" in text
    assert SECRET not in text


def test_dry_run_is_off_by_default_and_enabled_only_by_flag_or_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("NUWORKS_AGENT_DRY_RUN", raising=False)
    assert PlaywrightNuworks(FakePage()).dry_run is False
    monkeypatch.setenv("NUWORKS_AGENT_DRY_RUN", "0")
    assert PlaywrightNuworks(FakePage()).dry_run is False
    monkeypatch.setenv("NUWORKS_AGENT_DRY_RUN", "1")
    assert PlaywrightNuworks(FakePage()).dry_run is True
    assert PlaywrightNuworks(FakePage(), dry_run=False).dry_run is False
