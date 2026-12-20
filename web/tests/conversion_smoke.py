"""Exercise the built app and real HTTP/SSE routes with a simulated model."""

import json
import os
import sys
import tempfile
import threading
from pathlib import Path
from socket import socket
from unittest.mock import patch

import httpx
import uvicorn
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from backend import app as server


def run():
    xml = (ROOT / "backend/tests/flow.drawio").read_text()
    factory = httpx.AsyncClient

    def reply(request):
        assert str(request.url) == "https://api.deepseek.com/chat/completions"
        content = json.loads(request.content)["messages"][-1]["content"]
        assert content[1]["image_url"]["url"].startswith("data:image/png;base64,")
        data = {"choices": [{"delta": {"content": xml}, "finish_reason": "stop"}]}
        return httpx.Response(200, text=f"data: {json.dumps(data)}\n\ndata: [DONE]\n\n")

    with socket() as sock, tempfile.TemporaryDirectory(dir=ROOT) as folder:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
        service = uvicorn.Server(uvicorn.Config(server.app, log_level="warning"))
        ready = threading.Event()
        original = service.startup

        async def startup(**kwargs):
            await original(**kwargs)
            ready.set()

        service.startup = startup
        with (
            patch.object(server, "ORIGIN", url),
            patch.dict(
                os.environ, DATA_DIR=folder, DEEPSEEK_API_KEY="mock-server-only"
            ),
            patch(
                "backend.model.httpx.AsyncClient",
                side_effect=lambda **_: factory(transport=httpx.MockTransport(reply)),
            ),
        ):
            thread = threading.Thread(target=service.run, kwargs={"sockets": [sock]})
            thread.start()
            try:
                assert ready.wait(5)
                with sync_playwright() as p:
                    browser = p.chromium.launch(channel="chrome")
                    page = browser.new_page()
                    page.route("https://embed.diagrams.net/**", lambda r: r.abort())
                    page.goto(url)
                    page.locator("input[type=file]").set_input_files(
                        {
                            "name": "image.png",
                            "mimeType": "image/png",
                            "buffer": page.screenshot(),
                        }
                    )
                    page.get_by_role("button", name="开始转换").click()
                    with page.expect_download() as download:
                        page.get_by_role("button", name="下载生成稿").click()
                    result = download.value.path().read_text()
                    assert "现场采样" in result and 'source="n0"' in result
                    assert "mock-server-only" not in page.content() + page.evaluate(
                        "JSON.stringify([localStorage,sessionStorage])"
                    )
                    browser.close()
            finally:
                service.should_exit = True
                thread.join()


if __name__ == "__main__":
    run()
