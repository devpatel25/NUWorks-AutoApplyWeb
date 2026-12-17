"""FR-AGT-4: PDF render reuses the NUworks browser; a second sync_playwright() crashes."""

from typing import Any

import pytest
from test_playwright_nuworks import make

from nuworks_agent import wire


class _Page:
    def __init__(self) -> None:
        self.closed = False

    def close(self) -> None:
        self.closed = True


def test_pdf_renderer_renders_on_factory_page_and_never_starts_playwright(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def boom(*a: Any, **k: Any) -> None:
        raise AssertionError("nested sync_playwright")

    monkeypatch.setattr("playwright.sync_api.sync_playwright", boom)
    rendered: list[tuple[Any, Any]] = []
    monkeypatch.setattr(
        wire,
        "render_pdf",
        lambda page, c, t="": rendered.append((page, c)) or (b"%PDF", c),
    )
    page = _Page()
    with wire.pdf_renderer(lambda: page) as render:  # type: ignore[arg-type]
        assert render({"x": 1}) == (b"%PDF", {"x": 1})
        assert not page.closed
    assert rendered == [(page, {"x": 1})]
    assert page.closed


def test_page_closes_when_body_raises() -> None:
    page = _Page()
    with (
        pytest.raises(RuntimeError),
        wire.pdf_renderer(lambda: page),  # type: ignore[arg-type]
    ):
        raise RuntimeError
    assert page.closed


def test_nuworks_new_page_opens_in_the_same_context() -> None:
    nw, page = make()
    sentinel = object()
    page.context = type("C", (), {"new_page": lambda self: sentinel})()
    assert nw.new_page() is sentinel
