"""FR-AGT-5 FR-APR-6: real Playwright Nuworks adapter, driven by a fake page. Never real NUworks."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, Self

import pytest
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from nuworks_agent.check import nuworks_check
from nuworks_agent.doc_cap import TrackedUpload
from nuworks_agent.playwright_nuworks import PlaywrightNuworks, open_nuworks
from nuworks_agent.session import HOST, PROBE_URL, STATE_FILENAME, SessionExpired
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
# Real DOM (live diagnostics): <label for=X>Resume *</label><button id=X>add a new
# resume</button>, so the button's accessible name is "Resume..." and role+name finds
# nothing; and the upload form leaves two "Save" buttons (strict-mode ambiguity).
OLD_ADD = ("role", "button", "add a new resume")  # 0 matches in reality
OLD_SAVE = ("role", "button", "Save")  # 2 matches in reality
ADD_RESUME = DIALOG + ("role", "button", None, "filter", "add a new resume", None)
SAVE = DIALOG + ("role", "button", "Save", "filter", None, True)
CLOSE_BTN = ("role", "button", "Close")
NOT_ELIGIBLE = ("text", "don't qualify for this job", None)


def fx(name: str) -> dict[str, Any]:
    return json.loads((FIX / name).read_text())  # type: ignore[no-any-return]


class FakeResp:
    def __init__(self, data: Any, status: int = 200) -> None:
        self.status, self._data = status, data
        self.url = f"https://{HOST}/api/v3/files/chunk-file-upload"

    def json(self) -> Any:
        return self._data


class FakeOr:
    """locator.or_(other): visible when either side is."""

    def __init__(self, page: "FakePage", *keys: tuple[Any, ...]) -> None:
        self.page, self.keys = page, keys

    @property
    def first(self) -> "FakeOr":
        return self

    def wait_for(self, state: str = "visible", timeout: float | None = None) -> None:
        self.page.waits.append(self.keys)
        if not any(k in self.page.present for k in self.keys):
            raise PlaywrightTimeoutError(f"timeout waiting for {self.keys}")


class FakeLocator:
    def __init__(self, page: "FakePage", key: tuple[Any, ...]) -> None:
        self.page, self.key = page, key

    @property
    def first(self) -> "FakeLocator":
        return self

    def get_by_role(self, role: str, name: str | None = None) -> "FakeLocator":
        return FakeLocator(self.page, self.key + ("role", role, name))

    def filter(
        self, has_text: Any = None, visible: bool | None = None
    ) -> "FakeLocator":
        text = getattr(has_text, "pattern", has_text)
        text = text.lower() if isinstance(text, str) else text
        return FakeLocator(self.page, self.key + ("filter", text, visible))

    def or_(self, other: "FakeLocator") -> FakeOr:
        return FakeOr(self.page, self.key, other.key)

    def count(self) -> int:
        return 1 if self.key in self.page.present else 0

    def wait_for(self, state: str = "visible", timeout: float | None = None) -> None:
        if self.key not in self.page.present:
            raise PlaywrightTimeoutError(f"timeout waiting for {self.key}")

    def _maybe_timeout(self) -> None:
        if self.key in self.page.broken:
            raise PlaywrightTimeoutError(f"timeout on {self.key}")

    def click(self) -> None:
        self._maybe_timeout()
        self.page.clicks.append(self.key)
        self.page.events.append(("click", self.key))
        if self.key == APPLY_BTN and self.page.modal_opens:
            self.page.present.add(DIALOG)
            self.page.present.add(CLOSE_BTN)
            if self.page.modal_content:  # the Angular form renders late in real life
                self.page.present.add(ADD_RESUME)

    def fill(self, value: str) -> None:
        self._maybe_timeout()
        self.page.filled[self.key] = value

    def set_input_files(self, path: str) -> None:
        self._maybe_timeout()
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
        self.modal_content = True
        self.events: list[tuple[str, Any]] = []
        self.waits: list[tuple[Any, ...]] = []
        self.broken: set[tuple[Any, ...]] = {OLD_ADD, OLD_SAVE}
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

    def bring_to_front(self) -> None:
        self.events.append(("front", None))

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


def test_can_apply_waits_for_the_real_apply_form_not_just_the_dialog() -> None:
    nw, page = make()
    assert nw.can_apply(JOB) is True
    assert any(ADD_RESUME in w for w in page.waits)


def test_dialog_with_only_close_is_not_an_open_apply_modal() -> None:
    nw, page = make()
    page.modal_content = False  # shell rendered, form never did
    with pytest.raises(NuworksError, match="Apply form did not load"):
        nw.can_apply(JOB)
    with pytest.raises(NuworksError, match="not open"):
        nw.upload_resume(Path("x.pdf"), "L")


def test_nuworks_tab_is_fronted_before_ui_steps(tmp_path: Path) -> None:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(200, '"complete"')])
    nw.upload_resume(pdf, "Agent Resume")
    ev = page.events
    assert ev[0] == ("front", None)  # probe_apply: before the Apply click
    assert ev.index(("click", APPLY_BTN)) > 0
    second = ev.index(("front", None), 1)  # upload_resume: before Add a new resume
    assert second < ev.index(("click", ADD_RESUME))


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


EMPTY_DOCS = {"metadata": {"maxDocumentsAllowed": 20}, "models": []}


def _upload_ready(page: FakePage, conversion: list[Any]) -> None:
    page.present |= {DIALOG}
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    page.api[("GET", DOCS)] = [
        (200, EMPTY_DOCS),
        (200, fx("submit_documents_list.json")),
    ]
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
    assert SAVE in page.clicks and OLD_SAVE not in page.clicks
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


@pytest.mark.parametrize(
    "bad", ["", "7001&mode=def", "../x", "7 001", "²", "٣", "7001\n"]
)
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
        (200, after_delete),  # snapshot before upload
        (200, after_upload),  # find the NEW doc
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
        tracked=[TrackedUpload("8001", "app-0", False)],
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
    full["models"][0]["student_document_id"] = "8001"
    up = fx("submit_documents_list.json")
    up["models"][0]["document_label"] = "Resume app-1"
    page.api[("GET", DOCS)] = [(200, full), (200, full), (200, up)]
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
    assert res.uploaded_ids == ("7001",)  # leftover doc is tracked and cleanable


def test_dry_run_reports_exact_ids_it_would_delete_and_would_submit(
    tmp_path: Path,
) -> None:
    nw, _, lines = _dry_page()
    submit_application(nw, _dry_inp(tmp_path))
    text = "\n".join(lines)
    assert "would delete 8001" in text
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


# --- open_nuworks: persisted-session browser, closed on exit
class _ProbeResp:
    def __init__(self, status: int, login: bool) -> None:
        self.status, self.url, self._login = status, PROBE_URL, login

    def json(self) -> Any:
        return {"login": self._login}


class _Ctx:
    def __init__(self, browser: "_Browser") -> None:
        self.request = self
        self.browser = browser

    def get(self, url: str, **kw: Any) -> _ProbeResp:
        return _ProbeResp(200, self.browser.logged_in)

    def new_page(self) -> FakePage:
        return self.browser.page


class _Browser:
    def __init__(self, logged_in: bool) -> None:
        self.logged_in, self.page, self.closed, self.launches = (
            logged_in,
            FakePage(),
            False,
            0,
        )

    def new_context(self, **kw: Any) -> _Ctx:
        return _Ctx(self)

    def close(self) -> None:
        self.closed = True


def _launcher(browsers: list[_Browser], logged_in: bool) -> Callable[[bool], _Browser]:
    def launch(headless: bool) -> _Browser:
        assert headless is True
        b = _Browser(logged_in)
        browsers.append(b)
        return b

    return launch


@pytest.fixture
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path))
    (tmp_path / STATE_FILENAME).write_text("{}")
    monkeypatch.delenv("NUWORKS_AGENT_DRY_RUN", raising=False)
    return tmp_path


def test_open_nuworks_yields_adapter_and_closes_browser(home: Path) -> None:
    browsers: list[_Browser] = []
    with open_nuworks(launch=_launcher(browsers, True)) as nw:
        assert isinstance(nw, PlaywrightNuworks) and nw.dry_run is False
        assert not browsers[-1].closed
    assert all(b.closed for b in browsers)


def test_open_nuworks_dry_run_flag_and_env_default(
    home: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with open_nuworks(dry_run=True, launch=_launcher([], True)) as nw:
        assert nw.dry_run is True
    monkeypatch.setenv("NUWORKS_AGENT_DRY_RUN", "1")
    with open_nuworks(launch=_launcher([], True)) as nw:
        assert nw.dry_run is True
    with open_nuworks(dry_run=False, launch=_launcher([], True)) as nw:
        assert nw.dry_run is False


def test_open_nuworks_expired_session_raises_and_closes(home: Path) -> None:
    browsers: list[_Browser] = []
    with pytest.raises(SessionExpired), open_nuworks(launch=_launcher(browsers, False)):
        pytest.fail("must not yield")
    assert all(b.closed for b in browsers)


def test_open_nuworks_without_saved_state_is_expired(home: Path) -> None:
    (home / STATE_FILENAME).unlink()
    with pytest.raises(SessionExpired), open_nuworks(launch=_launcher([], True)):
        pytest.fail("must not yield")


def test_open_nuworks_closes_browser_when_body_raises(home: Path) -> None:
    browsers: list[_Browser] = []
    with pytest.raises(RuntimeError), open_nuworks(launch=_launcher(browsers, True)):
        raise RuntimeError("boom")
    assert all(b.closed for b in browsers)


# --- review fixes (#78)
def _pdf(tmp_path: Path) -> Path:
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    return pdf


@pytest.mark.parametrize(
    "step",
    [
        ADD_RESUME,
        ("css", "input[type=file]", None),
        ("role", "textbox", "Label"),
        SAVE,
    ],
)
def test_ui_step_timeout_becomes_nuworks_error(
    tmp_path: Path, step: tuple[Any, ...]
) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "complete")])
    page.broken.add(step)
    with pytest.raises(NuworksError):
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")


def test_ui_timeout_keeps_deleted_ids_in_submit_result(tmp_path: Path) -> None:
    nw, page = make(clock=iter(float(i) for i in range(10_000)).__next__)
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    full = {
        "metadata": {"maxDocumentsAllowed": 2},
        "models": [{"student_document_id": "7001"}, {"student_document_id": "9"}],
    }
    gone = {
        "metadata": {"maxDocumentsAllowed": 2},
        "models": [{"student_document_id": "9"}],
    }
    page.api[("GET", DOCS)] = [(200, full), (200, gone)]
    page.api[("GET", "/students/index.php?s=resume&ss=resumes&mode=del&id=7001")] = (
        200,
        "<html>",
    )
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (
        200,
        fx("job_detail_qualified_empty.json"),
    )
    page.broken.add(("role", "textbox", "Label"))
    inp = SubmitInput(
        "app-1",
        JOB,
        {"resume": 1},
        [DocState("resume", 1, "none")],
        _pdf(tmp_path),
        [TrackedUpload("7001", "app-0", False)],
    )
    res = submit_application(nw, inp)
    assert res.status == "failed" and res.deleted_ids == ("7001",)


def test_dry_run_cancel_timeout_is_still_a_dry_run_error(tmp_path: Path) -> None:
    nw, page, _ = _dry_page()
    page.broken.add(("role", "button", "Cancel"))
    res = submit_application(nw, _dry_inp(tmp_path))
    assert res.status == "failed" and "dry run" in (res.failure_reason or "")
    assert res.uploaded_ids == ("7001",)


def test_orphan_after_failed_conversion_is_surfaced_in_uploaded_ids(
    tmp_path: Path,
) -> None:
    ticks = iter(range(0, 10_000, 10))
    nw, page = make(clock=lambda: float(next(ticks)), convert_timeout_s=30)
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "processing")])
    page.api[("GET", DOCS)] = [
        (200, EMPTY_DOCS),
        (200, fx("submit_documents_list.json")),
    ]
    with pytest.raises(NuworksError) as e:
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")
    assert e.value.uploaded_ids == ("7001",)


def test_submit_result_carries_orphan_ids(tmp_path: Path) -> None:
    ticks = iter(range(0, 100_000, 10))
    nw, page = make(clock=lambda: float(next(ticks)), convert_timeout_s=30)
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    up = fx("submit_documents_list.json")
    up["models"][0]["document_label"] = "Resume app-1"
    page.api[("GET", DOCS)] = [
        (200, {"metadata": {"maxDocumentsAllowed": 20}, "models": []}),
        (200, {"metadata": {"maxDocumentsAllowed": 20}, "models": []}),
        (200, up),
    ]
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = (
        200,
        "processing",
    )
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (
        200,
        fx("job_detail_qualified_empty.json"),
    )
    inp = SubmitInput(
        "app-1", JOB, {"resume": 1}, [DocState("resume", 1, "none")], _pdf(tmp_path), []
    )
    res = submit_application(nw, inp)
    assert res.status == "failed" and res.uploaded_ids == ("7001",)


def test_retry_picks_the_new_doc_not_a_stale_one_with_the_same_label(
    tmp_path: Path,
) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "complete")])
    stale = fx("submit_documents_list.json")
    stale["models"][0] |= {
        "student_document_id": "6000",
        "document_label": "Agent Resume",
    }
    fresh = fx("submit_documents_list.json")
    fresh["models"] = [
        stale["models"][0],
        fresh["models"][0] | {"document_label": "Agent Resume"},
    ]
    page.api[("GET", DOCS)] = [(200, stale), (200, fresh)]
    up = nw.upload_resume(_pdf(tmp_path), "Agent Resume")
    assert up.student_document_id == "7001"


def test_upload_fails_fast_without_credentials(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    page.present |= {DIALOG}
    with pytest.raises(NuworksError, match="credentials"):
        nw.upload_resume(_pdf(tmp_path), "x")
    assert page.clicks == [APPLY_BTN] and page.files == []


def test_delete_verification_does_not_pass_when_models_missing() -> None:
    nw, page = make()
    page.api[("GET", "/students/index.php?s=resume&ss=resumes&mode=del&id=7001")] = (
        200,
        "<html>",
    )
    page.api[("GET", DOCS)] = (200, {"metadata": {}})
    with pytest.raises(NuworksError):
        nw.delete_document("7001")


def test_chunk_response_not_json_is_nuworks_error(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "complete")])

    class Bad(FakeResp):
        def json(self) -> Any:
            raise ValueError("html")

    page.chunk_response = Bad({})
    with pytest.raises(NuworksError):
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")


def test_navigating_away_closes_the_modal_flag(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    page.url = "https://elsewhere.example/"  # a later call re-navigates to search
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (200, {})
    nw.job_detail(JOB)
    _upload_ready(page, [(200, "complete")])
    with pytest.raises(NuworksError, match="modal"):
        nw.upload_resume(_pdf(tmp_path), "x")


# --- #81 pre-live hardening
def test_can_apply_goto_timeout_is_nuworks_error() -> None:
    nw, page = make()

    def boom(url: str) -> None:
        raise PlaywrightTimeoutError("goto")

    page.goto = boom  # type: ignore[method-assign]
    with pytest.raises(NuworksError):
        nw.can_apply(JOB)


def test_can_apply_apply_click_timeout_is_nuworks_error() -> None:
    nw, page = make()
    page.broken.add(APPLY_BTN)
    with pytest.raises(NuworksError):
        nw.can_apply(JOB)


def test_page_call_timeout_is_nuworks_error_so_recover_stuck_survives() -> None:
    nw, page = make()

    def boom(js: str, arg: dict[str, Any]) -> dict[str, Any]:
        raise PlaywrightTimeoutError("evaluate")

    page.evaluate = boom  # type: ignore[method-assign]
    with pytest.raises(NuworksError):
        nw.job_detail(JOB)


def test_session_expired_mid_upload_keeps_the_orphan_id(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(401, {})])
    with pytest.raises(SessionExpired) as e:
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")
    assert e.value.uploaded_ids == ("7001",)


def test_orphans_ignore_documents_the_student_uploaded_by_hand(tmp_path: Path) -> None:
    ticks = iter(range(0, 10_000, 10))
    nw, page = make(clock=lambda: float(next(ticks)), convert_timeout_s=30)
    nw.can_apply(JOB)
    _upload_ready(page, [(200, "processing")])
    after = fx("submit_documents_list.json")
    hand = after["models"][0] | {
        "student_document_id": "7777",
        "document_label": "My Own CV",
    }
    after["models"] = [hand, after["models"][0]]
    page.api[("GET", DOCS)] = [(200, EMPTY_DOCS), (200, after)]
    with pytest.raises(NuworksError) as e:
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")
    assert e.value.uploaded_ids == ("7001",)


def test_one_5xx_during_conversion_poll_is_retried(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(500, {}), (200, "complete")])
    assert (
        nw.upload_resume(_pdf(tmp_path), "Agent Resume").student_document_id == "7001"
    )


def test_persistent_5xx_during_conversion_poll_aborts(tmp_path: Path) -> None:
    nw, page = make()
    nw.can_apply(JOB)
    _upload_ready(page, [(503, {})])
    with pytest.raises(NuworksError):
        nw.upload_resume(_pdf(tmp_path), "Agent Resume")


# --- `agent nuworks-check`: local, server-free live smoke (always dry run)
def _check_env(
    full: bool = False,
) -> tuple[PlaywrightNuworks, FakePage, list[str], list[tuple[str, ...]]]:
    ticks = iter(range(10_000))
    lines: list[str] = []
    nw, page = make(clock=lambda: float(next(ticks)), dry_run=True, report=lines.append)
    page.emit_request(f"https://{HOST}/api/v3/x", {"authorization": SECRET})
    docs = {
        "metadata": {"maxDocumentsAllowed": 2 if full else 20},
        "models": [{"student_document_id": "8001"}, {"student_document_id": "9"}],
    }
    up = fx("submit_documents_list.json")
    up["models"][0]["document_label"] = "Smoke Label"
    page.api[("GET", DOCS)] = [(200, docs), (200, docs), (200, up)]
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = (
        200,
        "complete",
    )
    page.api[("GET", f"/api/v3/jobs/{JOB}")] = (
        200,
        fx("job_detail_qualified_empty.json"),
    )
    return nw, page, lines, []


def _run_check(
    nw: PlaywrightNuworks,
    lines: list[str],
    rec: list[tuple[str, ...]],
    pdf: Path | None,
) -> int:
    return nuworks_check(
        nw,
        JOB,
        pdf=pdf,
        label="Smoke Label",
        tracked=[TrackedUpload("8001", "app-0", False)],
        record=rec.append,
        report=lines.append,
    )


def test_check_without_pdf_reports_facts_and_cancels() -> None:
    nw, page, lines, rec = _check_env()
    assert _run_check(nw, lines, rec, None) == 0
    text = "\n".join(lines)
    assert "applied: no" in text
    assert "qualification block: no" in text
    assert "apply modal opens: yes" in text
    assert "documents: 2/20" in text
    assert ("role", "button", "Cancel") in page.clicks
    assert not page.files and rec == []
    assert not any(c["method"] == "POST" or "mode=del" in c["url"] for c in page.calls)
    assert SECRET not in text


def test_check_with_pdf_uploads_prints_ids_and_would_delete_never_deletes(
    tmp_path: Path,
) -> None:
    nw, page, lines, rec = _check_env(full=True)
    assert _run_check(nw, lines, rec, _pdf(tmp_path)) == 0
    text = "\n".join(lines)
    assert "documents: 2/2" in text
    assert "would delete 8001" in text
    assert "uploaded document id: 7001" in text
    assert rec == [("7001",)]  # tracked, so a later cap reset can clean it
    assert ("role", "button", "Cancel") in page.clicks
    assert not any(c["method"] == "POST" or "mode=del" in c["url"] for c in page.calls)


def test_check_blocked_posting_reports_block_and_skips_upload(tmp_path: Path) -> None:
    nw, page, lines, rec = _check_env()
    page.present.add(NOT_ELIGIBLE)
    assert _run_check(nw, lines, rec, _pdf(tmp_path)) == 0
    text = "\n".join(lines)
    assert "qualification block: yes" in text and "apply modal opens: no" in text
    assert not page.files and rec == []


def test_check_refuses_a_non_dry_adapter(tmp_path: Path) -> None:
    nw, page = make(dry_run=False)
    with pytest.raises(ValueError, match="dry"):
        nuworks_check(
            nw,
            JOB,
            pdf=None,
            label="x",
            tracked=[],
            record=lambda ids: None,
            report=print,
        )
    assert not page.calls


def test_check_upload_failure_still_tracks_orphan_and_cancels(tmp_path: Path) -> None:
    nw, page, lines, rec = _check_env()
    page.broken.add(SAVE)
    assert _run_check(nw, lines, rec, _pdf(tmp_path)) == 1
    assert ("role", "button", "Cancel") in page.clicks


def test_check_session_expired_mid_upload_still_records_the_orphan(
    tmp_path: Path,
) -> None:
    nw, page, lines, rec = _check_env()
    page.api[("GET", "/api/v3/student/documents/7001/conversion-status")] = (401, {})
    with pytest.raises(SessionExpired):
        _run_check(nw, lines, rec, _pdf(tmp_path))
    assert rec == [("7001",)]


def test_check_does_not_upload_when_the_cap_cannot_be_freed(tmp_path: Path) -> None:
    nw, page, lines, rec = _check_env(full=True)
    code = nuworks_check(
        nw,
        JOB,
        pdf=_pdf(tmp_path),
        label="Smoke Label",
        tracked=[],  # nothing agent-tracked: no slot can be freed
        record=rec.append,
        report=lines.append,
    )
    assert code == 0
    assert "cannot free a slot" in "\n".join(lines)
    assert not page.files and rec == []
    assert ("role", "button", "Cancel") in page.clicks
