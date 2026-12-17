"""FR-AGT-1: pair with the web app and call /api/agent/v1 with the device token.

The token is stored only on this laptop (0600) and sent only as a Bearer header to the
paired https origin. It is never printed, logged or put in an error message.
"""

import json
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from importlib.metadata import PackageNotFoundError, version
from typing import Any
from urllib.parse import quote, urlsplit

from nuworks_agent.session import config_dir, write_private_json

DEVICE_FILE = "device.json"
TIMEOUT_S = 30

# method, url, headers, body -> (status, response body)
Transport = Callable[[str, str, dict[str, str], bytes | None], tuple[int, bytes]]


class ApiError(Exception):
    """The app refused or failed a request. Message holds the status, never a secret."""


class Unauthorized(ApiError):
    """401: the device token is revoked or unknown. The student must pair again."""


class Conflict(ApiError):
    """409: the app refuses this move (illegal transition). Retrying cannot help."""


class RateLimited(ApiError):
    """429: over the per-device request limit. `retry_after` is the server's wait, if sent."""

    def __init__(self, retry_after: float | None = None, route: str = "request"):
        super().__init__(f"{route} failed (429)")
        self.retry_after = retry_after


def _retry_after(value: str | None) -> float | None:
    # ponytail: seconds form only; an HTTP-date falls back to the caller's default wait.
    try:
        secs = float(value or "")
    except ValueError:
        return None
    return secs if secs >= 0 else None


@dataclass(frozen=True)
class DeviceConfig:
    api_url: str
    token: str = field(repr=False)
    device_id: str
    supabase_url: str | None = None
    supabase_anon_key: str | None = field(default=None, repr=False)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would carry the Bearer header to another host (or to http): refuse it."""

    def redirect_request(self, *a: Any, **k: Any) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def urllib_transport(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with _OPENER.open(req, timeout=TIMEOUT_S) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        if e.code == 429:  # the body carries nothing we need; the header does
            raise RateLimited(_retry_after(e.headers.get("Retry-After"))) from None
        return e.code, e.read()
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise ApiError(f"could not reach the app ({type(e).__name__})") from None


def _origin(api_url: str) -> str:
    parts = urlsplit(api_url)
    local = parts.hostname in ("localhost", "127.0.0.1")
    if parts.scheme != "https" and not (parts.scheme == "http" and local):
        raise ValueError("api url must be https (http only for localhost)")
    if not parts.hostname:
        raise ValueError("api url has no host")
    if parts.username is not None or parts.password is not None:
        raise ValueError("api url must not contain credentials")
    parts.port  # noqa: B018 - raises ValueError on an out-of-range port
    return f"{parts.scheme}://{parts.netloc}"


def _supabase_url_ok(url: object) -> bool:
    """An https origin, or http on loopback for a local dev stack (the api_url rule)."""
    if not isinstance(url, str) or not url:
        return False
    try:
        return _origin(url) == url.removesuffix("/")
    except ValueError:
        return False


def _anon_key_ok(key: object) -> bool:
    return isinstance(key, str) and bool(key)


def _call(
    transport: Transport,
    method: str,
    api_url: str,
    route: str,
    body: Any = None,
    token: str | None = None,
) -> dict[str, Any]:
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    status, raw = transport(
        method, f"{_origin(api_url)}/api/agent/v1/{route}", headers, data
    )
    if status == 401:
        raise Unauthorized(f"{route}: not authorized (401)")
    if status == 429:
        raise RateLimited(route=route)
    if status == 409:
        raise Conflict(f"{route} failed (409)")
    if not 200 <= status < 300:
        raise ApiError(f"{route} failed ({status})")
    try:
        out = json.loads(raw)
    except ValueError:
        raise ApiError(f"{route}: response is not JSON") from None
    if not isinstance(out, dict):
        raise ApiError(f"{route}: response is not an object")
    return out


def save_device(cfg: DeviceConfig) -> None:
    write_private_json(
        DEVICE_FILE,
        {
            "api_url": cfg.api_url,
            "token": cfg.token,
            "device_id": cfg.device_id,
            "supabase_url": cfg.supabase_url,
            "supabase_anon_key": cfg.supabase_anon_key,
        },
    )


def load_device() -> DeviceConfig | None:
    try:
        raw = json.loads((config_dir() / DEVICE_FILE).read_text())
        # Unusable saved settings count as absent, so env overrides or the CLI error apply.
        url, anon = raw.get("supabase_url"), raw.get("supabase_anon_key")
        return DeviceConfig(
            raw["api_url"],
            raw["token"],
            raw["device_id"],
            url if _supabase_url_ok(url) else None,
            anon if _anon_key_ok(anon) else None,
        )
    except (OSError, ValueError, KeyError, TypeError):
        return None


def pair(
    api_url: str,
    code: str,
    device_name: str,
    *,
    transport: Transport = urllib_transport,
) -> DeviceConfig:
    """Swap the one-time code for a device token and store it on this laptop."""
    out = _call(
        transport, "POST", api_url, "pair", {"code": code, "device_name": device_name}
    )
    token, device_id = out.get("token"), out.get("device_id")
    if not isinstance(token, str) or not isinstance(device_id, str):
        raise ApiError("pair: response has no token")
    sb_url, sb_anon = out.get("supabase_url"), out.get("supabase_anon_key")
    if not (_supabase_url_ok(sb_url) and _anon_key_ok(sb_anon)):
        raise ApiError("pair: response has no supabase settings")
    cfg = DeviceConfig(_origin(api_url), token, device_id, sb_url, sb_anon)
    save_device(cfg)
    return cfg


def agent_version() -> str:
    try:
        return version("nuworks-agent")
    except PackageNotFoundError:
        return "0.0.0"


class ApiClient:
    def __init__(
        self, device: DeviceConfig, *, transport: Transport = urllib_transport
    ):
        self._d = device
        self._t = transport

    def _do(self, method: str, route: str, body: Any = None) -> dict[str, Any]:
        return _call(self._t, method, self._d.api_url, route, body, self._d.token)

    def config(self) -> dict[str, Any]:
        out = self._do("GET", "config")
        if not isinstance(out.get("search_config"), dict) or not isinstance(
            out.get("profile"), dict
        ):
            raise ApiError("config: malformed response")
        return out

    def upload_jobs(
        self, jobs: list[dict[str, Any]], *, silent: bool
    ) -> dict[str, Any]:
        return self._do("POST", "jobs", {"jobs": jobs, "silent": silent})

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self._do(
            "POST",
            "heartbeat",
            {
                "last_scrape_at": last_scrape_at,
                "version": agent_version(),
                "nuworks_session": nuworks_session,
            },
        )

    def session(self) -> dict[str, Any]:
        out = self._do("POST", "session")
        if not isinstance(out.get("access_token"), str):
            raise ApiError("session: malformed response")
        return out

    def register_document(
        self,
        app_id: str,
        doc_type: str,
        content: dict[str, Any],
        pdf_path: str,
        version: int,
        profile_version: int,
    ) -> str:
        out = self._do(
            "POST",
            "documents",
            {
                "application_id": app_id,
                "doc_type": doc_type,
                "content_json": content,
                "pdf_path": pdf_path,
                "version": version,
                "profile_version": profile_version,
            },
        )
        return str(out.get("document_id"))

    def work(self) -> dict[str, Any]:
        out = self._do("GET", "work")
        if not isinstance(out.get("applications"), list):
            raise ApiError("work: malformed response")
        # FR-AGT-2: a non-empty string is a request time; anything else (or an
        # older server's silence) is "no request".
        ts = out.get("login_requested_at")
        out["login_requested_at"] = ts if isinstance(ts, str) and ts else None
        return out

    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None:
        body: dict[str, Any] = {"status": status}
        if failure_reason is not None:
            body["failure_reason"] = failure_reason
        self._do("POST", f"applications/{quote(app_id, safe='')}/status", body)

    def record_uploads(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None:
        self._do(
            "POST",
            "uploads",
            {
                "uploads": [
                    {
                        "nuworks_document_id": d,
                        "application_id": app_id,
                        "is_transcript": False,
                    }
                    for d in uploaded
                ],
                "deleted_ids": list(deleted),
            },
        )
