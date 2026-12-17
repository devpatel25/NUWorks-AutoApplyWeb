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
    assert rendered == [(page, {"x": 1})]


def test_pdf_renderer_opens_and_closes_a_page_per_render_then_refronts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(wire, "render_pdf", lambda page, c, t="": (b"%PDF", c))
    pages: list[_Page] = []
    log: list[str] = []

    def factory() -> _Page:
        pages.append(_Page())
        return pages[-1]

    with wire.pdf_renderer(factory, lambda: log.append("front")) as render:  # type: ignore[arg-type]
        assert pages == []  # no tab held open between renders
        render({"a": 1})
        render({"b": 2})
    assert len(pages) == 2 and all(p.closed for p in pages)
    assert log == ["front", "front"]


def test_pdf_renderer_closes_the_page_when_render_raises(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def bad(page: Any, c: Any, t: str = "") -> None:
        raise RuntimeError("x")

    monkeypatch.setattr(wire, "render_pdf", bad)
    page = _Page()
    with (
        wire.pdf_renderer(lambda: page) as render,  # type: ignore[arg-type]
        pytest.raises(RuntimeError),
    ):
        render({})
    assert page.closed


def test_nuworks_new_page_opens_in_the_same_context() -> None:
    nw, page = make()
    sentinel = object()
    page.context = type("C", (), {"new_page": lambda self: sentinel})()
    assert nw.new_page() is sentinel
