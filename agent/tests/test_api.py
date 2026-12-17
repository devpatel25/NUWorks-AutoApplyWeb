"""FR-AGT-1: pair, device config on the laptop, Bearer client for /api/agent/v1.

Fake transport only: no test touches the network. Request bodies are validated against
the generated contract JSON Schema (packages/contract/generated/agent-v1).
"""

import json
import os
import stat
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from nuworks_agent import api

SCHEMAS = Path(__file__).parents[2] / "packages/contract/generated/agent-v1"
DEVICE_ID = "11111111-1111-4111-8111-111111111111"
BASE = "https://app.example.com"
SB_URL = "https://abc.supabase.co"
SB_ANON = "anon-public-key"
APP_ID = "22222222-2222-4222-8222-222222222222"


def validate(name: str, body: Any) -> None:
    schema = json.loads((SCHEMAS / f"{name}.json").read_text())
    Draft202012Validator(schema).validate(body)


class FakeTransport:
    def __init__(self, status: int = 200, body: Any = None) -> None:
        self.status = status
        self.body = body if body is not None else {"ok": True}
        self.calls: list[tuple[str, str, dict[str, str], Any]] = []

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, bytes]:
        self.calls.append((method, url, headers, json.loads(body) if body else None))
        return self.status, json.dumps(self.body).encode()


@pytest.fixture(autouse=True)
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("NUWORKS_AGENT_HOME", str(tmp_path / "home"))
    return tmp_path / "home"


def test_pair_sends_valid_request_and_stores_token_only_on_laptop(home: Path) -> None:
    t = FakeTransport(
        body={
            "device_id": DEVICE_ID,
            "token": "secret-token",
            "supabase_url": SB_URL,
            "supabase_anon_key": SB_ANON,
            "extra": 1,
        }
    )
    cfg = api.pair(BASE, "ABCD2345", "My laptop", transport=t)
    method, url, headers, body = t.calls[0]
    assert (method, url) == ("POST", f"{BASE}/api/agent/v1/pair")
    assert "Authorization" not in headers
    validate("PairRequest", body)
    assert body == {"code": "ABCD2345", "device_name": "My laptop"}
    saved = api.load_device()
    assert saved == cfg
    assert saved is not None and saved.token == "secret-token"
    assert saved.device_id == DEVICE_ID and saved.api_url == BASE
    f = home / "device.json"
    assert stat.S_IMODE(os.stat(f).st_mode) == 0o600
    assert stat.S_IMODE(os.stat(home).st_mode) == 0o700


def test_token_is_not_in_repr() -> None:
    cfg = api.DeviceConfig(api_url=BASE, token="secret-token", device_id=DEVICE_ID)
    assert "secret-token" not in repr(cfg)


def test_load_device_is_none_before_pairing() -> None:
    assert api.load_device() is None


@pytest.mark.parametrize(
    "url", ["http://app.example.com", "ftp://x", "app.example.com"]
)
def test_pair_refuses_non_https_url(url: str) -> None:
    t = FakeTransport()
    with pytest.raises(ValueError):
        api.pair(url, "ABCD2345", "My laptop", transport=t)
    assert t.calls == []


def test_pair_allows_http_localhost_for_dev() -> None:
    t = FakeTransport(
        body={
            "device_id": DEVICE_ID,
            "token": "tok",
            "supabase_url": SB_URL,
            "supabase_anon_key": SB_ANON,
        }
    )
    api.pair("http://localhost:3000", "ABCD2345", "My laptop", transport=t)
    assert t.calls[0][1] == "http://localhost:3000/api/agent/v1/pair"


def test_pair_rejects_response_without_token(home: Path) -> None:
    t = FakeTransport(
        body={
            "device_id": DEVICE_ID,
            "supabase_url": SB_URL,
            "supabase_anon_key": SB_ANON,
        }
    )
    with pytest.raises(api.ApiError):
        api.pair(BASE, "ABCD2345", "My laptop", transport=t)
    assert api.load_device() is None


def test_pair_bad_code_is_api_error_without_leaking_code() -> None:
    t = FakeTransport(status=400, body={"error": "bad code"})
    with pytest.raises(api.ApiError) as e:
        api.pair(BASE, "ABCD2345", "My laptop", transport=t)
    assert "ABCD2345" not in str(e.value)


def client(t: FakeTransport) -> api.ApiClient:
    return api.ApiClient(
        api.DeviceConfig(api_url=BASE, token="tok", device_id=DEVICE_ID), transport=t
    )


def test_client_sends_bearer_and_json_headers() -> None:
    t = FakeTransport(body={"search_config": {}, "profile": {}})
    client(t).config()
    method, url, headers, body = t.calls[0]
    assert (method, url, body) == ("GET", f"{BASE}/api/agent/v1/config", None)
    assert headers["Authorization"] == "Bearer tok"
    assert headers["Accept"] == "application/json"


def test_upload_jobs_and_heartbeat_bodies_match_contract() -> None:
    t = FakeTransport()
    c = client(t)
    c.heartbeat(last_scrape_at=None, nuworks_session="expired")
    c.heartbeat(last_scrape_at="2026-12-13T10:00:00+00:00", nuworks_session="ok")
    for _, url, headers, body in t.calls:
        assert url == f"{BASE}/api/agent/v1/heartbeat"
        assert headers["Content-Type"] == "application/json"
        validate("HeartbeatRequest", body)
    t2 = FakeTransport(body={"created": [], "duplicates": []})
    assert client(t2).upload_jobs([], silent=True) == {"created": [], "duplicates": []}
    validate("JobsUploadRequest", t2.calls[0][3])


def test_401_is_unauthorized_so_the_student_pairs_again() -> None:
    with pytest.raises(api.Unauthorized):
        client(FakeTransport(status=401, body={"error": "revoked"})).config()


@pytest.mark.parametrize("status", [400, 409, 429, 500])
def test_other_failures_are_api_error_with_status(status: int) -> None:
    with pytest.raises(api.ApiError) as e:
        client(FakeTransport(status=status, body={"error": "x"})).config()
    assert str(status) in str(e.value)
    assert "tok" not in str(e.value)


@pytest.mark.parametrize(
    "body",
    [{}, {"profile": {}}, {"search_config": {}}, {"search_config": 1, "profile": {}}],
)
def test_malformed_config_is_api_error_not_a_keyerror(body: dict[str, Any]) -> None:
    with pytest.raises(api.ApiError):
        client(FakeTransport(body=body)).config()


# --- the Bearer token must never follow a redirect (A02) -----------------------------


def test_redirect_is_not_followed_so_the_token_stays_on_the_paired_origin() -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    seen_auth: list[str | None] = []

    class Sink(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            seen_auth.append(self.headers.get("Authorization"))
            self.send_response(200)
            self.end_headers()

        def log_message(self, *a: object) -> None:  # silence
            pass

    sink = HTTPServer(("127.0.0.1", 0), Sink)

    class Redirect(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{sink.server_port}/steal")
            self.end_headers()

        def log_message(self, *a: object) -> None:
            pass

    hop = HTTPServer(("127.0.0.1", 0), Redirect)
    threads = [
        threading.Thread(target=s.serve_forever, daemon=True) for s in (sink, hop)
    ]
    for t in threads:
        t.start()
    try:
        status, _ = api.urllib_transport(
            "GET",
            f"http://127.0.0.1:{hop.server_port}/x",
            {"Authorization": "Bearer SECRET-TOKEN"},
            None,
        )
    finally:
        for s in (sink, hop):
            s.shutdown()
            s.server_close()
    assert status == 302
    assert seen_auth == []


def test_api_url_with_credentials_is_refused() -> None:
    with pytest.raises(ValueError):
        api.pair(
            "https://user:pw@app.example.com",
            "ABCD1234",
            "laptop",
            transport=FakeTransport(200, {"token": "t", "device_id": DEVICE_ID}),
        )


def test_work_status_and_uploads_calls_match_contract() -> None:
    t = FakeTransport(body={"applications": []})
    c = client(t)
    assert c.work() == {"applications": [], "login_requested_at": None}
    c.report_status(APP_ID, "submitting")
    c.report_status(APP_ID, "failed", "documents changed after approval")
    c.record_uploads(APP_ID, ("d1",), ("d0",))
    assert [(m, u.removeprefix(f"{BASE}/api/agent/v1/")) for m, u, *_ in t.calls] == [
        ("GET", "work"),
        ("POST", f"applications/{APP_ID}/status"),
        ("POST", f"applications/{APP_ID}/status"),
        ("POST", "uploads"),
    ]
    validate("StatusUpdateRequest", t.calls[1][3])
    assert t.calls[2][3] == {
        "status": "failed",
        "failure_reason": "documents changed after approval",
    }
    assert t.calls[3][3] == {
        "uploads": [
            {
                "nuworks_document_id": "d1",
                "application_id": APP_ID,
                "is_transcript": False,
            }
        ],
        "deleted_ids": ["d0"],
    }
    validate("UploadsRecordRequest", t.calls[3][3])


def test_report_status_cannot_escape_the_route_with_a_hostile_id() -> None:
    t = FakeTransport()
    client(t).report_status("../config", "submitted")
    assert t.calls[0][1] == f"{BASE}/api/agent/v1/applications/..%2Fconfig/status"


def test_fr_apr_5_409_raises_conflict() -> None:
    from nuworks_agent.api import ApiError, Conflict, _call

    with pytest.raises(Conflict) as e:
        _call(lambda *a: (409, b"{}"), "POST", "https://x.example", "r")
    assert isinstance(e.value, ApiError)


def test_fr_agt_5_session_and_register_document_routes() -> None:
    seen: list[tuple[str, str, Any]] = []

    def transport(
        m: str, u: str, h: dict[str, str], b: bytes | None
    ) -> tuple[int, bytes]:
        seen.append((m, u.rsplit("/", 1)[1], json.loads(b) if b else None))
        if u.endswith("/documents"):
            return 200, b'{"document_id": "d1"}'
        return 200, b'{"access_token": "t", "expires_at": "x"}'

    c = api.ApiClient(
        api.DeviceConfig("https://app.example", "tok", "dev"), transport=transport
    )
    assert c.session()["access_token"] == "t"
    assert c.register_document("a", "resume", {"k": 1}, "u/a/resume.pdf", 2, 3) == "d1"
    assert seen[1][2] == {
        "application_id": "a",
        "doc_type": "resume",
        "content_json": {"k": 1},
        "pdf_path": "u/a/resume.pdf",
        "version": 2,
        "profile_version": 3,
    }


# --- #110: 429 is a typed error carrying Retry-After --------------------------------


def test_429_is_rate_limited_without_retry_after_from_a_plain_transport() -> None:
    with pytest.raises(api.RateLimited) as e:
        client(FakeTransport(status=429, body={"error": "x"})).config()
    assert e.value.retry_after is None and "429" in str(e.value)
    assert isinstance(e.value, api.ApiError)


@pytest.mark.parametrize(
    ("header", "expected"), [("7", 7.0), ("0", 0.0), ("soon", None), ("-3", None)]
)
def test_urllib_transport_reads_retry_after_seconds(
    header: str, expected: float | None
) -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class Limited(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(429)
            self.send_header("Retry-After", header)
            self.end_headers()

        def log_message(self, *a: object) -> None:
            pass

    srv = HTTPServer(("127.0.0.1", 0), Limited)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with pytest.raises(api.RateLimited) as e:
            api.urllib_transport(
                "GET", f"http://127.0.0.1:{srv.server_port}/x", {}, None
            )
    finally:
        srv.shutdown()
        srv.server_close()
    assert e.value.retry_after == expected


def _pair_body(**over: Any) -> dict[str, Any]:
    return {
        "device_id": DEVICE_ID,
        "token": "secret-token",
        "supabase_url": SB_URL,
        "supabase_anon_key": SB_ANON,
        **over,
    }


def test_fr_onb_3_pair_saves_supabase_settings_in_0600_device_json(home: Path) -> None:
    cfg = api.pair(BASE, "ABCD2345", "L", transport=FakeTransport(body=_pair_body()))
    assert (cfg.supabase_url, cfg.supabase_anon_key) == (SB_URL, SB_ANON)
    f = home / "device.json"
    raw = json.loads(f.read_text())
    assert raw["supabase_url"] == SB_URL and raw["supabase_anon_key"] == SB_ANON
    assert stat.S_IMODE(os.stat(f).st_mode) == 0o600
    assert api.load_device() == cfg


def test_fr_onb_3_anon_key_is_not_in_repr() -> None:
    cfg = api.DeviceConfig(BASE, "tok", DEVICE_ID, SB_URL, "secret-anon-key")
    assert "secret-anon-key" not in repr(cfg)


# Choice: pair() requires the settings; a server that omits them is an ApiError
# and nothing is saved (the issue says pairing hands over everything).
@pytest.mark.parametrize(
    "over",
    [
        {"supabase_url": None},
        {"supabase_anon_key": None},
        {"supabase_url": 5},
        {"supabase_anon_key": ""},
        {"supabase_url": ""},
    ],
)
def test_fr_onb_3_pair_without_supabase_settings_is_api_error(
    over: dict[str, Any],
) -> None:
    body = _pair_body(**over)
    body = {k: v for k, v in body.items() if v is not None}
    with pytest.raises(api.ApiError, match="no supabase settings"):
        api.pair(BASE, "ABCD2345", "L", transport=FakeTransport(body=body))
    assert api.load_device() is None


def test_fr_onb_3_old_device_json_without_settings_still_loads(home: Path) -> None:
    home.mkdir(parents=True, exist_ok=True)
    (home / "device.json").write_text(
        json.dumps({"api_url": BASE, "token": "tok", "device_id": DEVICE_ID})
    )
    d = api.load_device()
    assert d is not None and d.token == "tok"
    assert d.supabase_url is None and d.supabase_anon_key is None


def test_fr_onb_3_positional_device_config_still_works() -> None:
    d = api.DeviceConfig(BASE, "tok", DEVICE_ID)
    assert d.supabase_url is None and d.supabase_anon_key is None


# Review fix: a malformed URL must not be saved, or `agent work` crashes later.
@pytest.mark.parametrize(
    "url",
    [
        "https://[",
        "https:///",
        "ftp://abc.supabase.co",
        "http://abc.supabase.co",
        "https://abc.supabase.co/path",
        "https://abc.supabase.co:99999",
        "https://user@abc.supabase.co",
    ],
)
def test_fr_onb_3_pair_rejects_malformed_supabase_url(home: Path, url: str) -> None:
    body = _pair_body(supabase_url=url)
    with pytest.raises(api.ApiError, match="no supabase settings"):
        api.pair(BASE, "ABCD2345", "L", transport=FakeTransport(body=body))
    assert api.load_device() is None


@pytest.mark.parametrize(
    "url", ["https://abc.supabase.co/", "http://127.0.0.1:54321", "http://localhost"]
)
def test_fr_onb_3_pair_accepts_https_origin_and_local_dev_stack(
    home: Path, url: str
) -> None:
    body = _pair_body(supabase_url=url)
    cfg = api.pair(BASE, "ABCD2345", "L", transport=FakeTransport(body=body))
    assert cfg.supabase_url == url


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("supabase_url", 17),
        ("supabase_url", "https://["),
        ("supabase_anon_key", 17),
        ("supabase_anon_key", ""),
    ],
)
def test_fr_onb_3_unusable_saved_settings_load_as_absent(
    home: Path, key: str, value: object
) -> None:
    home.mkdir(parents=True, exist_ok=True)
    saved = {"api_url": BASE, "token": "tok", "device_id": DEVICE_ID}
    saved |= {"supabase_url": SB_URL, "supabase_anon_key": SB_ANON, key: value}
    (home / "device.json").write_text(json.dumps(saved))
    d = api.load_device()
    assert d is not None and d.token == "tok"
    assert getattr(d, key) is None


@pytest.mark.parametrize(
    ("body", "want"),
    [
        (
            {"applications": [], "login_requested_at": "2026-12-16T10:00:00+00:00"},
            "2026-12-16T10:00:00+00:00",
        ),
        ({"applications": [], "login_requested_at": None}, None),
        ({"applications": []}, None),
        ({"applications": [], "login_requested_at": True}, None),
        ({"applications": [], "login_requested_at": 1}, None),
        ({"applications": [], "login_requested_at": ""}, None),
    ],
)
def test_fr_agt_2_work_login_requested_at_is_a_string_or_none(
    body: dict[str, Any], want: str | None
) -> None:
    out = client(FakeTransport(body=body)).work()
    assert out["login_requested_at"] == want
    assert out["applications"] == []


def test_fr_agt_2_work_ignores_unknown_keys_and_response_matches_schema() -> None:
    ts = "2026-12-16T10:00:00Z"
    body = {"applications": [], "login_requested_at": ts, "future_key": 1}
    out = client(FakeTransport(body=body)).work()
    assert out["login_requested_at"] == ts
    validate("WorkResponse", {"applications": [], "login_requested_at": ts})
