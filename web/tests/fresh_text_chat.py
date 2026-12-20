"""Exercise two text submissions in one tab, with the older response arriving last."""

import asyncio
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree as ET

from playwright.sync_api import sync_playwright


def run(origin):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=False)
        context = browser.new_context()
        page = context.new_page()
        pending = []
        page.route("**/api/tasks", lambda route: pending.append(route))
        page.route(
            "**/api/tasks/newtask/events?after=0",
            lambda route: route.fulfill(
                content_type="text/event-stream",
                body='data: {"type":"thinking","text":"核对本轮水洗工序"}\n\ndata: {"type":"text","text":"水洗产生废水。"}\n\ndata: {"type":"done","text":""}\n\n',
            ),
        )
        page.route(
            "**/api/tasks/newtask",
            lambda route: route.fulfill(
                json={
                    "status": "done",
                    "diagram_title": title,
                    "mermaid": "flowchart TD\nA[水洗]-->B[废水]",
                }
            ),
        )
        page.route(
            "**/api/tasks/previous/events?after=0",
            lambda route: route.fulfill(
                content_type="text/event-stream",
                body='data: {"type":"thinking","text":"旧项目思考记录"}\n\ndata: {"type":"text","text":"旧项目答复"}\n\ndata: {"type":"done","text":""}\n\n',
            ),
        )
        page.route(
            "**/api/tasks/previous",
            lambda route: route.fulfill(
                json={"status": "done", "mermaid": "flowchart TD\nA-->B"}
            ),
        )
        page.goto(
            origin.rstrip("/") + "/#/session/previous", wait_until="domcontentloaded"
        )
        page.locator(".messages").get_by_text("旧项目答复").wait_for()
        page.get_by_role("link", name="首页").click()

        def submit(text):
            page.get_by_role("button", name="用文字生成流程图").click()
            field = page.get_by_role("textbox", name="流程描述")
            field.fill(text)
            assert field.input_value() == text
            page.get_by_role("button", name="生成流程图").click()
            page.wait_for_url("**/#/new/*", timeout=5000)
            page.locator(".messages").get_by_text(text, exact=True).wait_for()

        submit("旧项目：钢材焊接")
        page.get_by_role("link", name="首页").click()
        submit("新项目：零件水洗")
        assert len(pending) == 2
        assert pending[1].request.post_data_json["text"] == "新项目：零件水洗"
        title = pending[1].request.post_data_json["diagram_title"]
        assert re.fullmatch(r"工艺流程图-\d{4}(?:-\d{2}){4}", title)
        assert page.locator(".bar strong").inner_text() == title
        assert "history" not in pending[1].request.post_data_json
        pending[1].fulfill(json={"id": "newtask"})
        page.wait_for_url("**/#/session/newtask")
        page.locator(".messages").get_by_text("水洗产生废水。").wait_for()
        pending[0].fulfill(json={"id": "oldtask"})
        page.evaluate(
            "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
        )
        assert page.url.endswith("/session/newtask")
        assert "旧项目" not in page.locator(".messages").text_content()
        assert "核对本轮水洗工序" in page.locator(".messages").text_content()
        page.reload(wait_until="domcontentloaded")
        page.locator(".bar strong").filter(has_text=title).wait_for()
        with page.expect_download(timeout=180000) as download:
            page.get_by_role("button", name="下载图件").click(timeout=180000)
        assert download.value.suggested_filename == title + ".drawio"
        frame = page.frame_locator("iframe")
        side = frame.locator(".geSidebarContainer").first
        assert side.evaluate("e => e.offsetWidth <= 1"), side.bounding_box()
        format_panel = frame.locator(".geSidebarContainer").last
        assert format_panel.evaluate("e => e.offsetWidth <= 1"), (
            format_panel.bounding_box()
        )
        field = page.locator(".composer textarea, textarea").last
        field.fill("我希望修改为横向的")
        with page.expect_request(
            lambda req: req.url.endswith("/api/tasks") and req.method == "POST"
        ) as outgoing:
            field.press("Enter")

        edit = outgoing.value.post_data_json
        assert edit["kind"] == "edit" and "水洗" in edit["xml"]

        sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
        from backend.edits import layout_page

        with ThreadPoolExecutor(1) as pool:
            result = pool.submit(
                asyncio.run,
                layout_page(edit["xml"], "RIGHT", edit.get("selected_page_id")),
            ).result()
        page.route(
            "**/api/tasks/changed",
            lambda r: r.fulfill(json={"status": "done", "xml": result}),
        )
        page.route(
            "**/api/tasks/changed/events?after=0",
            lambda r: r.fulfill(
                content_type="text/event-stream",
                body='data: {"type":"done","text":""}\n\n',
            ),
        )
        pending[2].fulfill(json={"id": "changed"})
        page.wait_for_url("**/#/session/changed")
        page.frame_locator("iframe").get_by_text("废水", exact=True).last.wait_for()
        with page.expect_download() as updated:
            page.get_by_role("button", name="下载图件").click()
        cells = ET.fromstring(Path(updated.value.path()).read_text())
        browser.close()
    edge = cells.find(".//mxCell[@edge='1']")
    x = [
        float(cells.find(f".//*[@id='{edge.get(attr)}']//mxGeometry").get("x"))
        for attr in ("source", "target")
    ]
    assert x[1] > x[0]


if __name__ == "__main__":
    run(os.environ.get("APP_URL", "http://127.0.0.1:18188"))
