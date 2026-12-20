import asyncio
import base64
import json
import os
import sqlite3
from contextlib import asynccontextmanager
from hashlib import sha256
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic, time
from typing import Annotated, Literal
from uuid import UUID, uuid4

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from .model import ConversionError, convert

DAY = 86400
SESSION_TTL = 90 * DAY
COOKIE = "s2d_session"
ORIGIN = os.getenv("APP_ORIGIN", "http://127.0.0.1:18188")
STATIC = Path(os.getenv("WEB_DIST", "web/dist"))
workers = {}
feeds = {}


def clean(db):
    now = int(time())
    db.execute("DELETE FROM tasks WHERE expires <= ?", (now,))


@asynccontextmanager
async def lifespan(app):
    folder = Path(os.getenv("DATA_DIR", "data"))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(folder / "results.db", isolation_level=None)
    (folder / "results.db").chmod(0o600)
    db.execute("PRAGMA secure_delete=ON")
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL,
        status TEXT NOT NULL, result TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, UNIQUE(owner,request_id))""")
    db.execute("CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner,created_at)")
    db.execute(
        "UPDATE tasks SET status='failed',result=? WHERE status='running'",
        (
            json.dumps(
                {"code": "INTERRUPTED", "error": "服务重启中断了转换，请重新提交。"}
            ),
        ),
    )
    app.state.db = db

    async def sweep():
        while True:
            clean(db)
            await asyncio.sleep(10)

    timer = asyncio.create_task(sweep())
    yield
    timer.cancel()
    for worker in list(workers.values()):
        worker.cancel()
    await asyncio.gather(timer, *list(workers.values()), return_exceptions=True)
    db.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def boundary(request, call_next):
    if request.method in ("POST", "DELETE") and request.headers.get("origin") != ORIGIN:
        return JSONResponse({"error": "请求来源无效"}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    cookie = getattr(request.state, "session_cookie", None)
    if cookie is not None:
        response.set_cookie(
            COOKIE,
            cookie,
            max_age=SESSION_TTL if cookie else 0,
            secure=ORIGIN.startswith("https://"),
            httponly=True,
            samesite="lax",
        )
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    return JSONResponse(
        {"error": "提交内容无效，请检查图片或输入内容。"}, status_code=422
    )


def visitor(request: Request):
    cookie = request.cookies.get(COOKIE)
    if not cookie:
        cookie = token_urlsafe(32)
        request.state.session_cookie = cookie
    return sha256(cookie.encode()).hexdigest()


Visitor = Annotated[str, Depends(visitor)]


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=30000)


class Task(BaseModel):
    request_id: UUID = Field(default_factory=uuid4)
    diagram_title: str | None = Field(default=None, max_length=80)
    selected_page_id: str | None = Field(default=None, max_length=512)
    selected_ids: list[str] = Field(default_factory=list, max_length=2000)
    reasoning_effort: Literal["off", "low", "high", "max"] = "low"
    web_search: bool = True
    history: list[Turn] = Field(default_factory=list, max_length=24)
    kind: Literal["image", "text", "edit"]
    image: str = Field(default="", max_length=14_000_000)
    text: str = Field(default="", max_length=30000)
    xml: str = Field(default="", max_length=2_000_000)

    @model_validator(mode="after")
    def input(self):
        if self.kind == "image":
            mime, _, data = self.image.partition(",")
            if mime not in (
                "data:image/png;base64",
                "data:image/jpeg;base64",
                "data:image/webp;base64",
            ):
                raise ValueError("图片类型无效")
            raw = base64.b64decode(data, validate=True)
            if not (
                raw.startswith(
                    {
                        "data:image/png;base64": b"\x89PNG\r\n\x1a\n",
                        "data:image/jpeg;base64": b"\xff\xd8\xff",
                        "data:image/webp;base64": b"RIFF",
                    }[mime]
                )
                and ("webp" not in mime or raw[8:12] == b"WEBP")
            ):
                raise ValueError("图片格式无效")
        elif not self.text.strip() or (self.kind == "edit" and not self.xml.strip()):
            raise ValueError("缺少修改要求或画布")
        return self


async def run_task(db, task_id, body):
    started = monotonic()
    events, wake = feeds[task_id]

    def emit(kind, text, tool=None, **details):
        event = {"type": kind, "text": text, **details}
        if tool:
            event["tool"] = tool
        events.append(event)
        wake.set()

    try:
        async with asyncio.timeout(600 if body.kind == "text" else 300):
            result = await convert(body, emit)
        state = "done"
    except asyncio.CancelledError:
        state, result = "failed", {"code": "STOPPED", "error": "已停止生成。"}
    except ConversionError as exc:
        state, result = "failed", {"code": exc.code, "error": str(exc)}
    except (TimeoutError, httpx.TimeoutException):
        state, result = (
            "failed",
            {"code": "MODEL_TIMEOUT", "error": "转换超时，请稍后重试。"},
        )
    except Exception:  # noqa: BLE001 - isolate worker failures from the event stream
        # Never expose upstream responses, original inputs or credentials.
        state, result = (
            "failed",
            {"code": "MODEL_ERROR", "error": "未能生成有效图件，请重新提交。"},
        )
    elapsed = round((monotonic() - started) * 1000)
    terminal = {"type": state, "text": result.get("error", ""), "elapsed_ms": elapsed}
    if body.diagram_title:
        result["diagram_title"] = body.diagram_title
    result["timeline"] = [*events, terminal]
    db.execute(
        "UPDATE tasks SET status=?,result=?,expires=? WHERE id=?",
        (state, json.dumps(result, ensure_ascii=False), int(time()) + DAY, task_id),
    )
    events.append(terminal)
    wake.set()


@app.post("/api/tasks", status_code=202)
async def submit(body: Task, request: Request, owner: Visitor):
    db = request.app.state.db
    request_id = str(body.request_id)
    fingerprint = sha256(body.model_dump_json().encode()).hexdigest()
    existing = db.execute(
        "SELECT id AS task_id,fingerprint FROM tasks WHERE owner=? AND request_id=?",
        (owner, request_id),
    ).fetchone()
    if existing:
        if existing["fingerprint"] != fingerprint:
            raise HTTPException(409, "本次提交的内容已变化，请重新提交。")
        return {"id": existing["task_id"]}
    if len(workers) >= 20:
        raise HTTPException(429, "正在处理的任务较多，请稍后重试。")
    task_id = uuid4().hex
    now = int(time())
    db.execute(
        "INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?)",
        (task_id, owner, now, now + DAY, "running", "{}", request_id, fingerprint),
    )
    feeds[task_id] = ([], asyncio.Event())
    worker = asyncio.create_task(run_task(db, task_id, body))
    workers[task_id] = worker

    def finished(_):
        # A cancellation can arrive before the coroutine has entered its try block.
        db.execute(
            "UPDATE tasks SET status='failed', result=? WHERE id=? AND status='running'",
            (
                json.dumps(
                    {"code": "INTERRUPTED", "error": "任务已中断，请重新提交。"}
                ),
                task_id,
            ),
        )
        workers.pop(task_id, None)
        feeds.pop(task_id, None)

    worker.add_done_callback(finished)
    return {"id": task_id}


@app.get("/api/tasks")
async def history(request: Request, owner: Visitor):
    rows = request.app.state.db.execute(
        "SELECT id,status,created_at FROM tasks WHERE owner=? AND expires>? ORDER BY created_at DESC",
        (owner, int(time())),
    )
    return {"tasks": [dict(row) for row in rows]}


async def owned(task_id: str, request: Request, owner: Visitor):
    record = request.app.state.db.execute(
        "SELECT status,result,created_at FROM tasks WHERE id=? AND owner=? AND expires>?",
        (task_id, owner, int(time())),
    ).fetchone()
    if record is None:
        raise HTTPException(404, "图件不存在或已过期。")
    return record


Owned = Annotated[sqlite3.Row, Depends(owned)]


@app.get("/api/tasks/{task_id}")
async def result(task_id: str, record: Owned):
    payload = json.loads(record["result"])
    payload.pop("timeline", None)
    return {
        "id": task_id,
        "status": record["status"],
        "created_at": record["created_at"],
        **payload,
    }


@app.post("/api/tasks/{task_id}/stop")
async def stop(task_id: str, record: Owned):
    if record["status"] == "running" and task_id in workers:
        worker = workers[task_id]
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)
        return {"id": task_id, "status": "failed"}
    return {"id": task_id, "status": record["status"]}


@app.get("/api/tasks/{task_id}/events")
async def task_events(task_id: str, record: Owned, after: int = 0):
    live = feeds.get(task_id)
    if live:
        events, wake = live
    else:
        payload = json.loads(record["result"])
        events = payload.get("timeline") or [
            {"type": record["status"], "text": payload.get("error", "")}
        ]
        wake = None

    async def stream():
        cursor = max(after, 0)
        while True:
            while cursor < len(events):
                event = events[cursor]
                cursor += 1
                yield "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"
            if wake is None or (events and events[-1]["type"] in ("done", "failed")):
                return
            if task_id not in workers:
                return
            wake.clear()
            try:
                await asyncio.wait_for(wake.wait(), 12)
            except TimeoutError:
                yield ": keepalive\n\n"

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@app.get("/healthz")
def health():
    return {"ok": True}


if STATIC.is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.get("/{path:path}")
    def web(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        target = (STATIC / path).resolve()
        if target.is_relative_to(STATIC.resolve()) and target.is_file():
            return FileResponse(target)
        return FileResponse(STATIC / "index.html")
