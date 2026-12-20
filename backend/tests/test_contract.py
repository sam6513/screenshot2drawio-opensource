import asyncio
import json
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend import app as server


class Contract(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory(dir="."))
        self.enterContext(
            patch.dict("os.environ", DATA_DIR=folder, DEEPSEEK_API_KEY="")
        )
        self.client = self.enterContext(
            TestClient(server.app, headers={"Origin": server.ORIGIN})
        )

    def test_retry_isolation_and_limits(self):
        body = {
            "request_id": "12345678-1234-1234-1234-123456789012",
            "kind": "text",
            "text": "制图",
        }

        def post(data):
            return self.client.post("/api/tasks", json=data)

        self.assertEqual(
            self.client.post(
                "/api/tasks", json=body, headers={"Origin": "https://other.invalid"}
            ).status_code,
            403,
        )
        task = post(body).json()["id"]
        self.assertEqual(post(body).json()["id"], task)
        self.assertEqual(post(dict(body, text="不同")).status_code, 409)
        self.assertEqual(
            self.client.get("/api/tasks/" + task).json()["code"], "CONFIG_ERROR"
        )
        self.client.cookies.clear()
        self.assertEqual(self.client.get("/api/tasks/" + task).status_code, 404)
        for image in [
            "data:image/png;base64,YQ==",
            "data:image/svg+xml;base64,YQ==",
            "x" * 14000001,
        ]:
            self.assertEqual(post({"kind": "image", "image": image}).status_code, 422)

    def test_stop_running_task(self):

        async def running(_body, emit):
            emit("thinking", "正在思考")
            await asyncio.Event().wait()

        with patch.object(server, "convert", running):
            identifier = self.client.post(
                "/api/tasks", json={"kind": "text", "text": "画图"}
            ).json()["id"]
            path = "/api/tasks/" + identifier
            self.assertEqual(
                self.client.post(path + "/stop").json()["status"], "failed"
            )
            self.assertEqual(self.client.get(path).json()["code"], "STOPPED")
            self.assertIn('"failed"', self.client.get(path + "/events").text)

    def test_resume_stream(self):

        async def convert(_body, emit):
            emit("thinking", "正在思考")
            emit("text", "已整理。")
            return {"mermaid": "flowchart TD\nA-->B"}

        with patch.object(server, "convert", convert):
            task = self.client.post(
                "/api/tasks", json={"kind": "text", "text": "画图"}
            ).json()["id"]
        url = "/api/tasks/" + task + "/events"

        def events(path):
            return [
                json.loads(line[6:])
                for line in self.client.get(path).iter_lines()
                if line.startswith("data: ")
            ]

        replay = events(url)
        self.assertEqual(
            [event["type"] for event in replay], ["thinking", "text", "done"]
        )
        self.assertEqual(events(url + "?after=2"), replay[2:])


class VisionContract(unittest.IsolatedAsyncioTestCase):
    async def respond(self, status, body):
        import httpx

        from backend.model import convert

        def respond(request):
            self.assertEqual(
                str(request.url), "https://api.deepseek.com/chat/completions"
            )
            self.assertEqual(request.headers["Authorization"], "Bearer dummy")
            payload = json.loads(request.content)
            self.assertEqual(payload["model"], "deepseek-flash")
            self.assertEqual(
                payload["messages"][-1]["content"][1],
                {
                    "type": "image_url",
                    "image_url": {"url": task.image, "detail": "high"},
                },
            )
            return httpx.Response(status, text=body)

        transport = httpx.MockTransport(respond)
        client = httpx.AsyncClient(transport=transport)
        self.enterContext(
            patch.dict("os.environ", DEEPSEEK_API_KEY="dummy", DEEPSEEK_MODEL="")
        )
        from backend.app import Task

        self.events = []
        task = Task(kind="image", image="data:image/png;base64,iVBORw0KGgo=")
        with patch("backend.model.httpx.AsyncClient", return_value=client):
            return await convert(
                task,
                lambda *args, **kwargs: self.events.append((args, kwargs)),
            )

    async def test_prefaced_xml_from_stream(self):
        xml = '<mxGraphModel><root><mxCell id="n" vertex="1"/></root></mxGraphModel>'
        deltas = [
            {"reasoning_content": "正在核对"},
            {"reasoning_content": "水量标注。"},
            {"content": "```xml\n" + xml[:15]},
            {"content": xml[15:] + "\n```"},
        ]
        data = "".join(
            "data: " + json.dumps({"choices": [{"delta": d}]}) + "\n\n" for d in deltas
        )
        result = await self.respond(
            200,
            data
            + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'
            + "data: [DONE]\n\n",
        )
        self.assertIn("<mxfile>", result["xml"])
        self.assertEqual(
            [args[0] for args, _ in self.events],
            ["thinking", "thinking", "tool_start", "tool_end", "text"],
        )
        self.assertEqual(
            "".join(args[1] for args, _ in self.events if args[0] == "thinking"),
            "正在核对水量标注。",
        )

    async def test_recovery(self):
        fragment = '<mxGraphModel><root><mxCell id="n" vertex="1"><mxGeometry/></mxCell><mxCell id="unfinished'
        data = (
            "data: "
            + json.dumps(
                {
                    "choices": [
                        {"delta": {"content": fragment}, "finish_reason": "length"}
                    ]
                }
            )
            + "\n\n"
        )
        result = await self.respond(200, data)
        self.assertTrue(result["partial"])
        self.assertNotIn("unfinished", result["xml"])
        self.assertIn('id="n"', result["xml"])

    async def test_no_leak_on_error(self):
        from backend.model import ConversionError

        with self.assertRaises(ConversionError) as caught:
            await self.respond(401, "dummy")
        self.assertNotIn("dummy", str(caught.exception))


class ProcessTextContract(unittest.IsolatedAsyncioTestCase):
    async def run_text(self, responses):
        import httpx

        from backend.model import PROCESS_SPEC, convert

        self.events = []
        self.requests = []

        def reply(request):
            messages = json.loads(request.content)["messages"]
            self.requests.append(messages)
            if len(self.requests) == 1:
                self.assertEqual(messages[0]["content"], PROCESS_SPEC)
                self.assertIn("只输出「B. 工艺流程描述」", messages[0]["content"])
                self.assertEqual(len(messages), 2)
                self.assertIn("喷涂铝制结构件", messages[-1]["content"])
            else:
                self.assertEqual(messages[0]["content"], fixture)
                self.assertTrue(messages[1]["content"].startswith(MAIN_POLICY))
                narrative = "".join(e[1] for e in self.events if e[0] == "text")
                self.assertEqual(messages[-1], {"role": "user", "content": narrative})
                self.assertEqual(self.events[-1][0], "tool_start")
            return httpx.Response(200, text=responses[len(self.requests) - 1])

        factory = httpx.AsyncClient
        from backend.model import FLOW_FORMAT as fixture
        from backend.model import MAIN_POLICY

        with (
            patch.dict("os.environ", DEEPSEEK_API_KEY="dummy"),
            patch(
                "backend.model.httpx.AsyncClient",
                side_effect=lambda **_: factory(transport=httpx.MockTransport(reply)),
            ),
        ):
            return await convert(
                server.Task(kind="text", text="喷涂铝制结构件"),
                lambda *args: self.events.append(args),
            )

    @staticmethod
    def stream(chunks, tokens, finish=True):
        records = [{"choices": [{"delta": {"content": chunk}}]} for chunk in chunks]
        records.append({"choices": [{"delta": {}, "finish_reason": "stop"}]})
        records.append({"choices": [], "usage": {"total_tokens": tokens}})
        return "".join("data: " + json.dumps(record) + "\n\n" for record in records) + (
            "data: [DONE]\n\n" if finish else ""
        )

    async def test_complete_description_then_editable_diagram(self):
        diagram = '---\nconfig:\n  flowchart:\n    defaultRenderer: elk\n    curve: step\n---\nflowchart TD\n A[["喷涂"]] -.-> B["废气"]'
        result = await self.run_text(
            [
                self.stream(["## B. 工艺流程描述\n", "喷涂产生废气。"], 110),
                self.stream([diagram], 80),
            ]
        )
        self.assertEqual(result, {"mermaid": diagram})
        self.assertEqual(
            [e[0] for e in self.events],
            ["text", "text", "usage", "tool_start", "usage", "tool_end"],
        )
        self.assertIn(("usage", "190"), self.events)

    async def test_drawing_detail_cutoff_counts_stages_and_substeps(self):
        for count, mode in ((7, "展开图"), (8, "主工艺简图")):
            source = "#### 1. 加工\n" + "\n".join(
                f"> ##### 1.{i} 操作{i}\n> - **污染物**：噪声" for i in range(1, count)
            )
            with self.subTest(count=count):
                diagram = "---\nconfig:\n  flowchart:\n    defaultRenderer: elk\n---\nflowchart TD\nA-->B"
                await self.run_text(
                    [self.stream([source], 10), self.stream([diagram], 5)]
                )
                self.assertIn(
                    f"{count} 个编号工艺节点，本次绘制{mode}",
                    self.requests[-1][1]["content"],
                )

    async def test_interrupted_description_never_starts_drawing(self):
        with self.assertRaises(ValueError):
            await self.run_text([self.stream(["部分说明"], 15, finish=False)])
        self.assertEqual(len(self.requests), 1)
        self.assertNotIn("tool_start", [e[0] for e in self.events])

    async def test_drawing_failure_keeps_completed_description(self):
        with self.assertRaises(ValueError):
            await self.run_text(
                [
                    self.stream(["工艺流程说明"], 15),
                    self.stream(["flowchart TD\nA-->B"], 5),
                ]
            )
        self.assertIn(("text", "工艺流程说明"), self.events)
        self.assertNotIn("tool_end", [e[0] for e in self.events])
