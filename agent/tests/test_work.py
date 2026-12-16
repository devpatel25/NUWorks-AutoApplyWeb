"""FR-APR-4, FR-APR-8: the work loop. Fakes only: no network, no NUworks, no claude."""

from dataclasses import dataclass, field
from typing import Any

import pytest

from nuworks_agent import api
from nuworks_agent.resume import FabricationBlocked, InvalidOutput
from nuworks_agent.session import SessionExpired
from nuworks_agent.submit import SubmitResult
from nuworks_agent.work import work_once, work_session


def app(i: str, status: str, **kw: Any) -> dict[str, Any]:
    return {"id": i, "status": status, "documents": [], **kw}


@dataclass
class FakeClient:
    apps: list[dict[str, Any]]
    calls: list[tuple[Any, ...]] = field(default_factory=list)
    beats: list[tuple[str | None, str]] = field(default_factory=list)

    def heartbeat(self, *, last_scrape_at: str | None, nuworks_session: str) -> None:
        self.beats.append((last_scrape_at, nuworks_session))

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
    assert len(sleeps) == 2 and beats[1::2] == ["expired", "expired"]


class FlakyReport(FakeClient):
    """Raises `exc` from report_status(<fail_on>) the first `times` calls."""

    def __init__(
        self,
        apps: list[dict[str, Any]],
        fail_on: str,
        exc: Exception,
        times: int = 1,
    ) -> None:
        super().__init__(apps)
        self.fail_on, self.exc, self.times = fail_on, exc, times

    def report_status(
        self, app_id: str, status: str, failure_reason: str | None = None
    ) -> None:
        if status == self.fail_on and self.times > 0:
            self.times -= 1
            raise self.exc
        super().report_status(app_id, status, failure_reason)


def test_fr_apr_8_lost_final_report_is_retried_without_resubmitting() -> None:
    n = {"i": 0}

    def counted(a: dict[str, Any]) -> SubmitResult:
        n["i"] += 1
        return ok_submit(a)

    c = FlakyReport(
        [app("a1", "approved")], "submitted", api.ApiError("status failed (502)")
    )
    carry: list[dict[str, Any]] = []
    work_once(c, tailor=never, submit=counted, interrupted=carry)
    c.apps = []  # server shows `submitting`: /work no longer lists it
    assert work_once(c, tailor=never, submit=counted, interrupted=carry) == "ok"
    assert n["i"] == 1
    assert statuses(c)[-1] == ("a1", "submitted", None)
    assert carry == []


def test_fr_apr_8_lost_uploads_record_is_retried_before_the_final_report() -> None:
    class C(FakeClient):
        fail = True

        def record_uploads(
            self, app_id: str, uploaded: tuple[str, ...], deleted: tuple[str, ...]
        ) -> None:
            if self.fail:
                self.fail = False
                raise api.ApiError("uploads failed (500)")
            super().record_uploads(app_id, uploaded, deleted)

    c, carry = C([app("a1", "approved")]), []
    work_once(c, tailor=never, submit=ok_submit, interrupted=carry)
    c.apps = []
    work_once(c, tailor=never, submit=ok_submit, interrupted=carry)
    assert ("uploads", "a1", ("d1",), ("d0",)) in c.calls
    assert statuses(c)[-1] == ("a1", "submitted", None)


def test_fr_apr_4_lost_pending_approval_report_does_not_rerun_claude() -> None:
    n = {"i": 0}

    def counted(_: dict[str, Any]) -> None:
        n["i"] += 1

    c = FlakyReport(
        [app("a1", "tailoring")], "pending_approval", api.ApiError("status (502)")
    )
    carry: list[dict[str, Any]] = []
    work_once(c, tailor=counted, submit=never, interrupted=carry)
    work_once(
        c, tailor=counted, submit=never, interrupted=carry
    )  # /work lists a1 again
    assert n["i"] == 1
    assert statuses(c) == [("a1", "pending_approval", None)]


def test_fr_apr_4_persistent_409_on_pending_approval_drops_the_app() -> None:
    n = {"i": 0}

    def counted(_: dict[str, Any]) -> None:
        n["i"] += 1

    c = FlakyReport(
        [app("a1", "tailoring")],
        "pending_approval",
        api.Conflict("status failed (409)"),
        times=99,
    )
    carry: list[dict[str, Any]] = []
    work_once(c, tailor=counted, submit=never, interrupted=carry)
    assert carry == [] and n["i"] == 1


def test_fr_apr_4_malformed_work_items_are_skipped_not_fatal() -> None:
    c = FakeClient(
        [
            {"status": "tailoring"},  # no id
            "junk",  # type: ignore[list-item]
            {"id": "a0", "status": "approved"},  # no documents key: submit KeyErrors
            app("a1", "approved"),
        ]
    )

    def picky(a: dict[str, Any]) -> SubmitResult:
        a["documents"]
        return ok_submit(a)

    assert work_once(c, tailor=never, submit=picky) == "ok"
    assert ("a1", "submitted", None) in statuses(c)[-1:] or (
        "a1",
        "submitted",
        None,
    ) in statuses(c)


def test_a09_failure_reason_never_echoes_exception_text() -> None:
    from nuworks_agent.submit import NuworksError

    def leaky(_: dict[str, Any]) -> None:
        raise NuworksError("student@northeastern.edu resume text")

    c = FakeClient([app("a1", "tailoring")])
    work_once(c, tailor=leaky, submit=never)
    (_, status, reason) = statuses(c)[0]
    assert status == "failed" and "northeastern" not in (reason or "")


def test_fr_apr_8_submit_api_error_carries_the_app_for_resubmit() -> None:
    n = {"i": 0}

    def flaky(a: dict[str, Any]) -> SubmitResult:
        n["i"] += 1
        if n["i"] == 1:
            raise api.ApiError("documents failed (502)")  # e.g. fetching the PDF
        return ok_submit(a)

    c, carry = FakeClient([app("a1", "approved")]), []
    work_once(c, tailor=never, submit=flaky, interrupted=carry)
    assert [a["id"] for a in carry] == ["a1"]
    c.apps = []  # server shows `submitting`
    assert work_once(c, tailor=never, submit=flaky, interrupted=carry) == "ok"
    assert statuses(c) == [("a1", "submitting", None), ("a1", "submitted", None)]
    assert carry == []


def test_a09_unexpected_submit_error_reports_failed_with_a_fixed_reason() -> None:
    def boom(_: dict[str, Any]) -> SubmitResult:
        raise RuntimeError("student@northeastern.edu")

    c = FakeClient([app("a1", "approved")])
    assert work_once(c, tailor=never, submit=boom) == "ok"
    (_, status, reason) = statuses(c)[-1]
    assert status == "failed" and reason and "northeastern" not in reason


def test_a09_unexpected_tailor_error_reports_failed_with_a_fixed_reason() -> None:
    def boom(_: dict[str, Any]) -> None:
        raise RuntimeError("student@northeastern.edu")

    c = FakeClient([app("a1", "tailoring"), app("a2", "tailoring")])
    assert work_once(c, tailor=boom, submit=never) == "ok"  # no crash, a2 still handled
    assert [s[:2] for s in statuses(c)] == [("a1", "failed"), ("a2", "failed")]
    assert all("northeastern" not in (s[2] or "") for s in statuses(c))


def test_fr_apr_8_session_expiry_while_tailoring_waits_without_failing() -> None:
    def expired(_: dict[str, Any]) -> None:
        raise SessionExpired()

    c = FakeClient([app("a1", "tailoring")])
    assert work_once(c, tailor=expired, submit=never) == "session_expired"
    assert statuses(c) == []


def test_fr_apr_4_tailoring_still_runs_after_an_expired_submit() -> None:
    def expired(_: dict[str, Any]) -> SubmitResult:
        raise SessionExpired()

    seen: list[str] = []
    c = FakeClient([app("a1", "approved"), app("a2", "tailoring")])
    res = work_once(c, tailor=lambda a: seen.append(a["id"]), submit=expired)
    assert res == "session_expired" and seen == ["a2"]


def test_fr_apr_8_carried_app_survives_a_second_expired_app_in_the_same_pass() -> None:
    def expired(_: dict[str, Any]) -> SubmitResult:
        raise SessionExpired()

    c, carry = FakeClient([app("a1", "approved"), app("a2", "approved")]), []
    work_once(c, tailor=never, submit=expired, interrupted=carry)
    c.apps = [app("a3", "approved")]
    work_once(c, tailor=never, submit=expired, interrupted=carry)
    assert [a["id"] for a in carry] == ["a1"]


def test_fr_apr_8_submitting_report_blip_skips_to_the_next_app() -> None:
    c = FlakyReport(
        [app("a1", "approved"), app("a2", "approved")],
        "submitting",
        api.ApiError("status failed (502)"),
    )
    submitted: list[str] = []

    def sub(a: dict[str, Any]) -> SubmitResult:
        submitted.append(a["id"])
        return ok_submit(a)

    assert work_once(c, tailor=never, submit=sub) == "ok"
    assert submitted == ["a2"]  # a1 is not submitted without a `submitting` mark


def test_fr_apr_8_persistent_submit_api_error_fails_after_three_tries() -> None:
    def down(_: dict[str, Any]) -> SubmitResult:
        raise api.ApiError("documents failed (502)")

    c, carry = FakeClient([app("a1", "approved")]), []
    for _ in range(3):
        work_once(c, tailor=never, submit=down, interrupted=carry)
        c.apps = []
    (_, status, reason) = statuses(c)[-1]
    assert status == "failed" and reason and "502" not in reason
    assert carry == []


def test_fr_apr_8_session_expiry_still_records_partial_deletes() -> None:
    def expired(_: dict[str, Any]) -> SubmitResult:
        e = SessionExpired()
        e.deleted_ids = ("d0",)  # type: ignore[attr-defined]
        e.uploaded_ids = ()  # type: ignore[attr-defined]
        raise e

    c = FakeClient([app("a1", "approved")])
    assert work_once(c, tailor=never, submit=expired) == "session_expired"
    assert ("uploads", "a1", (), ("d0",)) in c.calls


def test_fr_apr_8_any_submit_exception_still_records_partial_uploads() -> None:
    def boom(_: dict[str, Any]) -> SubmitResult:
        e = TimeoutError("playwright")
        e.deleted_ids = ("d0",)  # type: ignore[attr-defined]
        raise e

    c = FakeClient([app("a1", "approved")])
    work_once(c, tailor=never, submit=boom)
    assert ("uploads", "a1", (), ("d0",)) in c.calls
    assert statuses(c)[-1][1] == "failed"


def test_fr_agt_6_work_loop_sends_one_heartbeat_per_poll_with_state() -> None:
    sleeps: list[float] = []
    n = {"i": 0}

    class C(FakeClient):
        def work(self) -> dict[str, Any]:
            n["i"] += 1
            return super().work()

    c = C([])
    work_session(
        c,
        tailor=never,
        submit=never,
        sleep=sleeps.append,
        stop=lambda: n["i"] >= 2,
        last_scrape_at=lambda: "2026-12-15T10:00:00Z",
    )
    assert c.beats == [("2026-12-15T10:00:00Z", "ok")] * 2  # one per idle pass
    assert all(s >= 30 for s in sleeps)  # at most one heartbeat per 30s


def test_fr_agt_6_failed_heartbeat_never_breaks_the_work_loop() -> None:
    n = {"i": 0}

    class C(FakeClient):
        def heartbeat(
            self, *, last_scrape_at: str | None, nuworks_session: str
        ) -> None:
            raise api.ApiError("heartbeat failed (502)")

    c = C([app("a1", "approved")])
    work_session(
        c,
        tailor=never,
        submit=ok_submit,
        sleep=lambda _: n.update(i=n["i"] + 1),
        stop=lambda: n["i"] >= 2,
    )
    assert ("a1", "submitted", None) in statuses(c)
    assert n["i"] == 2  # survived the failed heartbeats and polled again


def test_fr_agt_6_revoked_token_on_heartbeat_ends_the_loop() -> None:
    class C(FakeClient):
        def heartbeat(
            self, *, last_scrape_at: str | None, nuworks_session: str
        ) -> None:
            raise api.Unauthorized("revoked")

    with pytest.raises(api.Unauthorized):
        polls = {"i": 0}
        work_session(
            C([]),
            tailor=never,
            submit=never,
            sleep=lambda _: polls.update(i=polls["i"] + 1),
            stop=lambda: polls["i"] >= 3,  # red guard: never loop forever
        )


def _session_run(
    c: FakeClient,
    stored: dict[str, str],
    *,
    submit: Any = never,
    tailor: Any = never,
    polls: int = 1,
) -> None:
    n = {"i": 0}
    work_session(
        c,
        tailor=tailor,
        submit=submit,
        sleep=lambda _: n.update(i=n["i"] + 1),
        stop=lambda: n["i"] >= polls,
        nuworks_state=lambda: stored["v"],
        record_nuworks_state=lambda v: stored.update(v=v),
    )


def test_fr_agt_6_idle_pass_reports_the_stored_expired_state_not_ok() -> None:
    c, stored = FakeClient([]), {"v": "expired"}  # `agent run` saw the expiry
    _session_run(c, stored)
    assert [b[1] for b in c.beats] == ["expired"]  # one beat, not before+after
    assert stored["v"] == "expired"


def test_fr_agt_6_successful_submit_proves_session_ok_and_stores_it() -> None:
    c, stored = FakeClient([app("a1", "approved")]), {"v": "expired"}
    _session_run(c, stored, submit=ok_submit)
    assert [b[1] for b in c.beats] == ["expired", "ok"]
    assert stored["v"] == "ok"


def test_fr_agt_6_expiry_seen_by_the_work_pass_is_stored_for_other_loops() -> None:
    def expired(_: dict[str, Any]) -> SubmitResult:
        raise SessionExpired()

    c, stored = FakeClient([app("a1", "approved")]), {"v": "ok"}
    _session_run(c, stored, submit=expired)
    assert [b[1] for b in c.beats] == ["ok", "expired"]
    assert stored["v"] == "expired"


def test_fr_agt_6_heartbeat_is_sent_before_a_long_pass_starts() -> None:
    order: list[str] = []

    class C(FakeClient):
        def heartbeat(
            self, *, last_scrape_at: str | None, nuworks_session: str
        ) -> None:
            order.append("beat")

    def slow_tailor(_: dict[str, Any]) -> None:
        order.append("tailor")

    _session_run(C([app("a1", "tailoring")]), {"v": "ok"}, tailor=slow_tailor)
    assert order == ["beat", "tailor", "beat"]


def test_fr_agt_6_idle_pass_sends_exactly_one_heartbeat() -> None:
    # before+after ms apart would write 2 agent_events rows per poll (3-6k a day)
    c = FakeClient([])
    _session_run(c, {"v": "ok"})
    assert len(c.beats) == 1


def test_fr_agt_6_unwritable_state_file_does_not_end_the_loop(
    capsys: pytest.CaptureFixture[str],
) -> None:
    def broken(_: str) -> None:
        raise OSError(13, "Permission denied", "/home/someone/nuworks_session.json")

    c = FakeClient([app("a1", "approved")])
    n = {"i": 0}
    work_session(
        c,
        tailor=never,
        submit=ok_submit,
        sleep=lambda _: n.update(i=n["i"] + 1),
        stop=lambda: n["i"] >= 2,
        nuworks_state=lambda: "expired",
        record_nuworks_state=broken,
    )
    assert n["i"] == 2  # polled again
    assert ("a1", "submitted", None) in statuses(c)
    err = capsys.readouterr().err
    assert "someone" not in err and "Permission" not in err  # no paths or detail
