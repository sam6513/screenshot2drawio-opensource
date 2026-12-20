"""Browser regression for live previews and edits on the real Draw.io canvas."""

import json
import os
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from xml.etree import ElementTree as ET

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1]
LAB = (WEB.parent / "backend/tests/flow.drawio").read_text()


def run():
    next_preview, finish, fail = Event(), Event(), Event()

    def portion(keep):
        doc = ET.fromstring(LAB)
        root = doc.find(".//root")
        for cell in list(root):
            if cell.get("id") not in keep:
                root.remove(cell)
        return ET.tostring(doc, encoding="unicode")

    class Handler(SimpleHTTPRequestHandler):
        def do_GET(self):
            if "/events?" not in self.path:
                return super().do_GET()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()

            def emit(type, text):
                self.wfile.write(
                    (
                        "data: " + json.dumps({"type": type, "text": text}) + "\n\n"
                    ).encode()
                )
                self.wfile.flush()

            if "/partial-fail/" in self.path:
                emit("preview", portion(["0", "1", "n0"]))
                fail.wait(190)
                emit("failed", "图件未完成。")
                return
            if "/live/" in self.path:
                emit("preview", portion(["0", "1", "n0"]))
                next_preview.wait(190)
                emit("preview", portion(["0", "1", "n0", "n1", "en0-n1"]))
                finish.wait(30)
            emit("done", "")

    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Handler, directory=WEB / "dist")
    )
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as driver:
            browser = driver.chromium.launch(
                headless=False,
                channel="chrome" if not os.getenv("CHROMIUM") else None,
                executable_path=os.getenv("CHROMIUM"),
            )
            page = browser.new_page(viewport={"width": 1920, "height": 1080})
            page.set_default_timeout(15000)
            page.add_init_script("""window.editorEvents=[];
                window.addEventListener('message',e=>{
                  if(e.origin==='https://embed.diagrams.net' && typeof e.data==='string' && e.data.startsWith('{')){
                    const kind=JSON.parse(e.data).event;
                    if(kind)window.editorEvents.push(kind);
                  }
                });""")
            origin = f"http://127.0.0.1:{server.server_port}/"
            result = LAB
            requests = []

            def task(route):
                nonlocal result
                if route.request.method == "GET":
                    route.fulfill(json={"tasks": []})
                    return
                body = route.request.post_data_json
                requests.append(body)
                doc = ET.fromstring(body["xml"])
                root = doc.find(".//root")
                for cell in list(root):
                    if cell.get("id") == "n2" or "n2" in (
                        cell.get("source"),
                        cell.get("target"),
                    ):
                        root.remove(cell)
                result = ET.tostring(doc, encoding="unicode")
                route.fulfill(json={"id": "edited" + str(len(requests))})

            page.route("**/api/tasks", task)
            page.route(
                "**/api/tasks/partial-fail",
                lambda r: r.fulfill(json={"status": "failed", "error": "图件未完成。"}),
            )
            page.route(
                "**/api/tasks/live",
                lambda r: r.fulfill(json={"status": "done", "xml": LAB}),
            )
            page.route(
                re.compile(r"/api/tasks/edited\d+$"),
                lambda r: r.fulfill(json={"status": "done", "xml": result}),
            )
            page.goto(origin)
            assert page.locator(".notes>span").evaluate(
                "e=>getComputedStyle(e).fontSize==='12px' && getComputedStyle(e).fontWeight==='400'"
            )
            page.goto(origin + "#/session/live")
            frame = page.frame_locator("iframe")

            def shape(value):
                return frame.get_by_text(value, exact=True).last

            shape("现场采样").wait_for(timeout=180000)
            iframe = page.locator("iframe")
            iframe.evaluate("el=>el.dataset.testFrame='original'")
            download = page.get_by_role("button", name="下载图件")
            expect(download).to_be_disabled()
            next_preview.set()
            shape("样品交接").wait_for()
            assert (
                not shape("报告审核").count()
                and iframe.get_attribute("data-test-frame") == "original"
            )
            expect(download).to_be_disabled()
            if folder := os.getenv("DIAGRAM_SCREENSHOTS"):
                page.screenshot(path=str(Path(folder) / "live-preview.png"))
            finish.set()
            shape("报告审核").wait_for()
            expect(download).to_be_enabled()
            assert iframe.get_attribute("data-test-frame") == "original"

            events = page.evaluate("window.editorEvents")
            assert (
                events.count("load") == 1
                and events.count("fit") == 1
                and events.count("merge") == 2
            )

            def rename(old, new):
                shape(old).dblclick()
                page.keyboard.press("ControlOrMeta+A")
                page.keyboard.insert_text(new)
                page.keyboard.press("F2")

            rename("现场采样", "保留手工标注")

            def remove():
                shape("实验室检测").click()
                page.get_by_role("textbox", name="修改要求").fill("删除选中节点")
                page.get_by_role("button", name="发送修改要求").click()
                expect(page.get_by_role("button", name="撤销改图")).to_be_enabled()
                assert (
                    not shape("实验室检测").count()
                    and shape("保留手工标注").is_visible()
                )
                assert (
                    requests[-1]["selected_ids"] == ["n2"]
                    and requests[-1]["selected_page_id"] == "diagram-1"
                )

            remove()
            if folder:
                page.screenshot(path=str(Path(folder) / "selected-edit.png"))
            page.get_by_role("button", name="撤销改图").click()
            shape("实验室检测").wait_for()
            with page.expect_download() as saved:
                download.click()
            restored = saved.value.path().read_text()
            assert (
                "保留手工标注" in restored
                and 'id="en1-n2"' in restored
                and 'id="en2-n3"' in restored
            )
            remove()
            rename("保留手工标注", "后续手工调整")
            page.get_by_role("button", name="撤销改图").click()
            expect(page.get_by_role("alert")).to_have_text(
                "画布上有后续修改，已为您保留。"
            )
            assert (
                not shape("实验室检测").count() and shape("后续手工调整").is_visible()
            )
            page.goto(origin + "#/session/partial-fail")
            shape("现场采样").wait_for(timeout=180000)
            fail.set()
            expect(page.get_by_role("alert")).to_have_text("图件未完成。")
            expect(iframe).to_have_count(0)
            expect(download).to_be_disabled()
            expect(page.get_by_role("button", name="发送修改要求")).to_be_disabled()
            browser.close()
    finally:
        next_preview.set()
        finish.set()
        fail.set()
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    run()
