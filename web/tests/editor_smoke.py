"""Run after npm run build. Requires Python Playwright and Chrome or Chromium."""

import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1]
LAB = (WEB.parent / "backend/tests/flow.drawio").read_text()


def run():
    thinking_next = Event()
    thinking_read = Event()
    thought_a = "检查输入图中的主流程和支线。"
    thought_b = "\n\t逐项核对步骤、方向和文字。" * 12 + "核对完毕。"
    release = Event()
    stopped = Event()

    class Handler(SimpleHTTPRequestHandler):
        def do_GET(self):
            path = urlsplit(self.path).path
            if not path.endswith("/events"):
                return super().do_GET()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()

            def emit(type, text="", **fields):
                data = json.dumps(
                    dict(type=type, text=text, **fields), ensure_ascii=False
                )
                self.wfile.write(f"data: {data}\n\n".encode())
                self.wfile.flush()

            if "/edited/" in path:
                if self.path.endswith("after=0"):
                    emit("thinking", thought_a)
                    thinking_next.wait(30)
                    emit("thinking", thought_b)
                    thinking_read.wait(30)
                    emit("text", "已识别流程")
                    return  # reconnect with cursor 3, keep the first fragment
                assert self.path.endswith("after=3")
                emit("text", "，正在制图。")
                emit(
                    "tool_start",
                    "构建 Draw.io 图件",
                    tool="render_drawio",
                    call_id="c1",
                )
                release.wait(30)
                emit("tool_end", "已添加报告审核。", tool="render_drawio", call_id="c1")
                emit("source", "资料示例", url="https://example.com/water")
                emit("usage", "124")
            if "/question/" in path:
                emit("text", "图中最后一步是报告审核。")
            if "/stoptest/" in path:
                emit("thinking", "正在思考")
                stopped.wait(30)
                emit("failed", "已停止生成。")
                return
            emit("done", elapsed_ms=3000)

    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Handler, directory=WEB / "dist")
    )
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                headless=False,
                channel="chrome" if not os.getenv("CHROMIUM") else None,
                executable_path=os.getenv("CHROMIUM"),
            )
            page = browser.new_page(viewport={"width": 1920, "height": 1080})
            ids = iter(["edited", "question", "stoptest"])
            page.route(
                "**/api/tasks",
                lambda route: route.fulfill(
                    json={"tasks": []}
                    if route.request.method == "GET"
                    else {"id": next(ids)}
                ),
            )
            page.route(
                "**/api/tasks/edited",
                lambda route: route.fulfill(
                    json={"id": "edited", "status": "done", "xml": LAB}
                ),
            )
            page.route(
                "**/api/tasks/text",
                lambda route: route.fulfill(
                    json={
                        "id": "text",
                        "status": "done",
                        "mermaid": "---\nconfig:\n  flowchart:\n    defaultRenderer: elk\n---\nflowchart TD\nA[采样] --> B[[检测]]\nB -.-> W(废液)\nlinkStyle 0 stroke:#333333,stroke-width:1px,stroke-dasharray:0;\nlinkStyle 1 stroke:#333333,stroke-dasharray:2 3;",
                    }
                ),
            )
            page.route(
                "**/api/tasks/question",
                lambda route: route.fulfill(
                    json={"status": "done", "unchanged": True, "xml": LAB}
                ),
            )
            page.route(
                "**/api/tasks/stoptest",
                lambda route: route.fulfill(
                    json={"status": "failed", "error": "已停止生成。"}
                ),
            )

            def stop(route):
                stopped.set()
                route.fulfill(json={"id": "stoptest", "status": "failed"})

            page.route("**/api/tasks/stoptest/stop", stop)
            posts = []
            page.on(
                "request",
                lambda r: (
                    posts.append(r)
                    if r.url.endswith("/api/tasks") and r.method == "POST"
                    else None
                ),
            )
            page.goto(origin)
            page.evaluate("""async () => {
              const response = await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
              const clipboardData = new DataTransfer();
              clipboardData.items.add(new File([await response.blob()], '粘贴.png', {type:'image/png'}));
              window.dispatchEvent(new ClipboardEvent('paste', {clipboardData}));
            }""")
            preview = page.get_by_role("img", name="待转换图片预览")
            preview.wait_for()
            assert preview.evaluate(
                "async img => {await img.decode();return img.naturalWidth > 0}"
            )
            assert (
                page.get_by_role("button", name="开始转换").is_visible() and not posts
            )
            pasted_url = preview.get_attribute("src")
            page.locator("input[type=file]").set_input_files(
                {
                    "name": "input.png",
                    "mimeType": "image/png",
                    "buffer": preview.screenshot(),
                }
            )
            assert (
                page.get_by_role("button", name="开始转换").is_visible()
                and page.url == origin
            )
            page.wait_for_function(
                "url => document.querySelector('.upload-preview').src !== url",
                arg=pasted_url,
            )
            assert not posts
            page.route(
                "**/api/tasks/start",
                lambda r: r.fulfill(json={"status": "done", "xml": LAB}),
            )
            page.goto(origin + "#/session/start")
            page.locator("iframe").wait_for()
            assert (
                page.get_by_role("button", name="深度思考").get_attribute(
                    "aria-pressed"
                )
                == "true"
            )
            assert (
                page.get_by_role("button", name="启用互联网搜索").get_attribute(
                    "aria-pressed"
                )
                == "true"
            )
            assert not page.get_by_text("检测行业知识库", exact=False).count()
            assert not page.get_by_role("img", name="待转换图片预览").count()
            frame = page.frame_locator('iframe[title="Draw.io 编辑器"]')
            frame.get_by_text("现场采样", exact=True).last.dblclick(timeout=180000)
            page.keyboard.press("ControlOrMeta+A")
            page.keyboard.insert_text("人工修改的水量")
            page.keyboard.press("F2")
            page.get_by_role("textbox", name="修改要求").fill("增加报告审核")
            with page.expect_request(
                lambda r: r.method == "POST" and r.url.endswith("/api/tasks")
            ) as req:
                page.get_by_role("button", name="发送修改要求").click()
            assert req.value.post_data_json["history"] == []
            assert "人工修改的水量" in req.value.post_data_json["xml"]
            assert (
                req.value.post_data_json["web_search"]
                and req.value.post_data_json["reasoning_effort"] == "high"
            )
            page.wait_for_url("**/session/edited")
            thought = page.locator("[data-thinking-stream]")
            page.wait_for_function(
                "s=>document.querySelector('[data-thinking-stream]')?.textContent===s",
                arg=thought_a,
            )
            height = thought.bounding_box()["height"]
            thinking_next.set()
            page.wait_for_function(
                "s=>document.querySelector('[data-thinking-stream]')?.textContent===s",
                arg=thought_a + thought_b,
            )
            assert thought.count() == 1 and thought.bounding_box()["height"] == height
            assert thought.evaluate(
                "e=>e.scrollLeft>0 && e.scrollWidth-e.clientWidth-e.scrollLeft<2"
            )
            assert not page.locator("[data-chat-running]").count()
            if folder := os.getenv("THINKING_SCREENSHOTS"):
                page.screenshot(path=str(Path(folder) / "thinking-live.png"))
            thinking_read.set()
            page.get_by_text("已识别流程，正在制图。", exact=True).wait_for()
            page.locator("[data-tool=render_drawio][data-state=running]").wait_for()
            assert page.get_by_role("button", name="停止生成").is_visible()
            release.set()
            page.locator("[data-tool=render_drawio][data-state=ok]").wait_for()
            detail = page.locator("details[data-thinking-detail]").last
            assert not detail.get_attribute("open") and not thought.count()
            detail.locator("summary").click()
            assert (
                detail.locator("p").text_content() == thought_a + thought_b
                and detail.locator("p").is_visible()
            )
            detail.locator("summary").click()
            page.get_by_text("网页来源（1）").click()
            assert (
                page.get_by_role("link", name="资料示例", exact=False).get_attribute(
                    "href"
                )
                == "https://example.com/water"
            )
            assert page.get_by_text("124", exact=False).is_visible()
            assert page.get_by_role("button", name="重新生成").is_visible()
            assert not page.get_by_text("已识别流程已识别流程", exact=False).count()
            with page.expect_download() as exported:
                page.get_by_role("button", name="下载图件").click(timeout=180000)
            assert "报告审核" in exported.value.path().read_text()

            # Plain questions keep the same live editor instance and its current edits.
            frame.get_by_text("报告审核", exact=True).last.dblclick(timeout=180000)
            page.keyboard.press("ControlOrMeta+A")
            page.keyboard.insert_text("手工审核")
            page.keyboard.press("F2")
            page.get_by_role("button", name="深度思考").click()
            page.get_by_role("button", name="启用互联网搜索").click()
            page.get_by_role("textbox", name="修改要求").fill("最后一步是什么？")
            with page.expect_request(
                lambda r: r.method == "POST" and r.url.endswith("/api/tasks")
            ) as question:
                page.get_by_role("textbox", name="修改要求").press("Enter")
            body = question.value.post_data_json
            assert body["reasoning_effort"] == "off" and not body["web_search"]
            assert any(m["content"] == "增加报告审核" for m in body["history"])
            assert "手工审核" in body["xml"]
            page.get_by_text("图中最后一步是报告审核。", exact=True).wait_for()
            with page.expect_download() as exported:
                page.get_by_role("button", name="下载图件").click(timeout=180000)
            assert "手工审核" in exported.value.path().read_text()
            page.get_by_role("button", name="重新生成").click()
            page.get_by_role("button", name="停止生成").click()
            page.get_by_role("alert").get_by_text("已停止生成。").wait_for()
            assert page.get_by_text("图中最后一步是报告审核。", exact=True).count() == 1
            page.goto(origin + "#/session/text")
            with page.expect_download(timeout=180000) as exported:
                page.get_by_role("button", name="下载图件").click(timeout=180000)
            xml = exported.value.path().read_text()
            assert "采样" in xml and "废液" in xml
            assert "fillColor=#eeeeee" in xml and "dashPattern=2 3" in xml
            from xml.etree import ElementTree as ET

            cells = ET.fromstring(xml)
            edges = cells.findall(".//mxCell[@edge='1']")
            assert len(edges) == 2
            assert sum("dashed=1" in edge.get("style", "") for edge in edges) == 1
            process = next(
                cell
                for cell in cells.iter("mxCell")
                if "shape=process" in cell.get("style", "")
            )
            assert "fillColor=#eeeeee" in process.get("style")
            assert "strokeColor=#36393d" in process.get("style")
            assert "edgeStyle=orthogonalEdgeStyle" in xml
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    run()
