"""FR-APR-4, FR-APR-8: the work loop. Fakes only: no network, no NUworks, no claude."""

from dataclasses import dataclass, field
from typing import Any

import pytest

from nuworks_agent import api
from nuworks_agent.resume import FabricationBlocked, InvalidOutput
from nuworks_agent.session import SessionExpired
from nuworks_agent.submit import NuworksError, SubmitResult
from nuworks_agent.work import work_once, work_session


def app(i: str, status: str, **kw: Any) -> dict[str, Any]:
    return {"id": i, "status": status, "documents": [], **kw}


@dataclass
class FakeClient:
    apps: list[dict[str, Any]]
    calls: list[tuple[Any, ...]] = field(default_factory=list)

    def work(self) -> dict[str, Any]:
        return {"applications": self.apps}

    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None:
        self.calls.append(("status", app_id, status, failure_reason))

    def record_uploads(
        self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
    ) -> None:
        self.calls.append(("uploads", app_id, uploaded, deleted))


def statuses(c: FakeClient) -> list[tuple[Any, ...]]:
    return [x[1:] for x in c.calls if x[0] == "status"]


def ok_submit(_: dict[str, Any]) -> SubmitResult:
    return SubmitResult(status="submitted", uploaded_ids=("d1",), deleted_ids=("d0",))


def never(_: dict[str, Any]) -> Any:
    raise AssertionError("must not be called")


def test_fr_apr_4_tailoring_app_is_tailored_then_pending_approval() -> None:
    c, seen = FakeClient([app("a1", "tailoring")]), []
    work_once(c, tailor=seen.append, submit=never)
    assert [a["id"] for a in seen] == ["a1"]
    assert statuses(c) == [("a1", "pending_approval", None)]


def test_fr_apr_4_approved_app_goes_submitting_then_submitted_and_records_uploads() -> (
    None
):
    c = FakeClient([app("a1", "approved")])
    work_once(c, tailor=never, submit=ok_submit)
    assert statuses(c) == [
        ("a1", "submitting", None),
        ("a1", "submitted", None),
    ]
    assert ("uploads", "a1", ("d1",), ("d0",)) in c.calls


def test_fr_apr_8_failed_submit_reports_reason() -> None:
    c = FakeClient([app("a1", "approved")])
    work_once(
        c,
        tailor=never,
        submit=lambda _: SubmitResult("failed", "documents changed after approval"),
    )
    assert statuses(c)[-1] == ("a1", "failed", "documents changed after approval")


def test_fr_apr_8_invalid_output_retries_once_quietly() -> None:
    n = {"i": 0}

    def flaky(_: dict[str, Any]) -> None:
        n["i"] += 1
        if n["i"] == 1:
            raise InvalidOutput("bad json")

    c = FakeClient([app("a1", "tailoring")])
    work_once(c, tailor=flaky, submit=never)
    assert n["i"] == 2
    assert statuses(c) == [("a1", "pending_approval", None)]


def test_fr_apr_8_second_failure_reports_failed_with_readable_reason() -> None:
    def bad(_: dict[str, Any]) -> None:
        raise InvalidOutput("bad json")

    c = FakeClient([app("a1", "tailoring")])
    work_once(c, tailor=bad, submit=never)
    (_, status, reason) = statuses(c)[0]
    assert status == "failed" and reason


def test_fr_tlr_5_fabrication_is_not_retried() -> None:
    n = {"i": 0}

    def fab(_: dict[str, Any]) -> None:
        n["i"] += 1
        raise FabricationBlocked(["claims Rust"])

    c = FakeClient([app("a1", "tailoring")])
    work_once(c, tailor=fab, submit=never)
    assert n["i"] == 1
    assert statuses(c)[0][1] == "failed"


def test_fr_apr_8_session_expiry_waits_without_failing_the_application() -> None:
    def expired(_: dict[str, Any]) -> SubmitResult:
        raise SessionExpired()

    c = FakeClient([app("a1", "approved"), app("a2", "approved")])
    res = work_once(c, tailor=never, submit=expired)
    assert res == "session_expired"
    # a1 was moved to submitting; the second app is untouched and no failure is reported
    assert all(s[1] != "failed" for s in statuses(c))
    assert not any(s[0] == "a2" for s in statuses(c))


def test_fr_agt_8_apps_are_handled_one_at_a_time_in_order() -> None:
    order: list[str] = []
    c = FakeClient([app("a1", "tailoring"), app("a2", "approved")])
    work_once(
        c,
        tailor=lambda a: order.append("t" + a["id"]),
        submit=lambda a: (order.append("s" + a["id"]), ok_submit(a))[1],
    )
    assert order == ["ta1", "sa2"]


def test_fr_apr_4_unauthorized_propagates() -> None:
    def revoked(_: dict[str, Any]) -> None:
        raise api.Unauthorized("401")

    with pytest.raises(api.Unauthorized):
        work_once(FakeClient([app("a1", "tailoring")]), tailor=revoked, submit=never)


def test_fr_apr_4_session_polls_every_30s_and_survives_api_errors() -> None:
    sleeps: list[float] = []
    n = {"i": 0}

    class Flaky(FakeClient):
        def work(self) -> dict[str, Any]:
            n["i"] += 1
            if n["i"] == 1:
                raise api.ApiError("work failed (502)")
            return super().work()

    c = Flaky([app("a1", "approved")])
    work_session(
        c,
        tailor=never,
        submit=ok_submit,
        sleep=sleeps.append,
        stop=lambda: n["i"] >= 2,
    )
    assert sleeps and all(30 <= s <= 60 for s in sleeps)
    assert ("a1", "submitted", None) in statuses(c)


def test_fr_apr_8_transient_api_error_while_tailoring_retries_once() -> None:
    n = {"i": 0}

    def flaky(_: dict[str, Any]) -> None:
        n["i"] += 1
        if n["i"] == 1:
            raise api.ApiError("documents failed (502)")

    c = FakeClient([app("a1", "tailoring")])
    work_once(c, tailor=flaky, submit=never)
    assert n["i"] == 2
    assert statuses(c) == [("a1", "pending_approval", None)]


def test_fr_apr_8_failed_submit_still_records_uploaded_and_deleted_ids() -> None:
    c = FakeClient([app("a1", "approved")])
    work_once(
        c,
        tailor=never,
        submit=lambda _: SubmitResult(
            "failed", "NUworks rejected the application", False, ("d1",), ("d0",)
        ),
    )
    assert ("uploads", "a1", ("d1",), ("d0",)) in c.calls
    assert statuses(c)[-1][1] == "failed"


def test_fr_apr_8_relogin_continues_the_interrupted_app_once() -> None:
    n = {"i": 0}

    def flaky(a: dict[str, Any]) -> SubmitResult:
        n["i"] += 1
        if n["i"] == 1:
            raise SessionExpired()
        return ok_submit(a)

    c, carry = FakeClient([app("a1", "approved")]), []
    assert work_once(c, tailor=never, submit=flaky, interrupted=carry) == (
        "session_expired"
    )
    c.apps = []  # the server moved a1 to submitting, so /work no longer lists it
    assert work_once(c, tailor=never, submit=flaky, interrupted=carry) == "ok"
    assert statuses(c) == [("a1", "submitting", None), ("a1", "submitted", None)]
    assert carry == []


def test_fr_apr_8_session_loop_waits_and_tells_the_app_the_session_expired() -> None:
    sleeps: list[float] = []
    beats: list[str] = []
    n = {"i": 0}

    class C(FakeClient):
        def work(self) -> dict[str, Any]:
            n["i"] += 1
            return super().work()

        def heartbeat(
            self, *, last_scrape_at: str | None, nuworks_session: str
        ) -> None:
            beats.append(nuworks_session)

    def expired(_: dict[str, Any]) -> SubmitResult:
        raise SessionExpired()

    work_session(
        C([app("a1", "approved")]),
        tailor=never,
        submit=expired,
        sleep=sleeps.append,
        stop=lambda: n["i"] >= 2,
    )
    assert len(sleeps) == 2 and beats == ["expired", "expired"]
