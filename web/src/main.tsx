import { submitTask } from "./api";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDown,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowUp,
  Stop,
  Monitor,
} from "@phosphor-icons/react";
import { Editor, type Diagram, type EditorHandle } from "./Editor";
import {
  api,
  errorText,
  HttpError,
  post,
  type Submission,
  type Task,
} from "./api";
import {
  ChatRunning,
  ChatModes,
  ChatNote,
  appendEvent,
  historyMessages,
  type Note,
} from "./Conversation";
import { taskEvents } from "./stream";
import inputCss from "./vendor/deepseek-harness/ui-conversation/client/skeleton/InputBar.module.css";
import "./style.css";

const processTitle = (time: number) => "工艺流程图-" + new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}).format(time).replace(/[ :]/g, "-");
const filename = (name: string) =>
  (name.replace(/\.[^.]+$/, "").slice(0, 60) || "流程图") + ".drawio";
function downloadXml(xml: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([xml], { type: "application/xml;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const saved = new Map<
  string,
  { title: string; prompt: string; request: Submission }
>();
type StartingChat = {
  title: string;
  prompt: string;
  request: Submission;
  result: Promise<{ id: string } | { error: string }>;
};
const starting = new Map<string, StartingChat>();
const navigate = (path: string) => {
  location.hash = path;
};
function BrandMark() {
  return (
    <svg
      className="brand-mark"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 2L18 8M7 2L18 13M2 2L18 18M2 7L13 18M2 12L8 18"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <rect
        x="2"
        y="2"
        width="16"
        height="16"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
}
function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="top">
      <a className="brand" href="#/">
        <BrandMark />
        图转图
      </a>
      {children}
    </header>
  );
}
function Home() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const selectedName = file?.name;
  const [preview, setPreview] = useState("");
  const selectedPreview = preview;
  const startButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const select = useCallback((file: File) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("请选择 PNG、JPG 或 WebP 图片。");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("请选择不超过 10 MiB 的图片。");
      return;
    }
    setFile(file);
    setWriting(false);
    setError("");
  }, []);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]") || (e.target instanceof HTMLTextAreaElement && e.clipboardData?.getData("text/plain"))) return;
      const item = Array.from(e.clipboardData?.items || [])
        .find((i) => i.kind === "file" && i.type.startsWith("image/"))
        ?.getAsFile();
      if (item) {
        e.preventDefault();
        select(item);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [select]);
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const sourceRoute = location.hash;
      let body: Submission;
      let label: string;
      if (writing) {
        body = { kind: "text", text: text.trim(), diagram_title: processTitle(Date.now()) };
        label = text.trim();
      } else {
        if (!file) return;
        const image = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(new Error("图片读取失败，请重新选择。"));
          r.readAsDataURL(file);
        });
        body = { kind: "image", image };
        label = file.name || "流程图截图";
      }
      body.request_id = crypto.randomUUID();
      body.reasoning_effort = "high";
      body.web_search = true;
      if (writing) {
        const id = crypto.randomUUID();
        starting.clear();
        starting.set(id, {
          title: body.diagram_title!, prompt: label, request: body,
          result: submitTask(body).catch(e => ({ error: errorText(e) })),
        });
        navigate("/new/" + id);
        return;
      }
      const task = await submitTask(body);
      if (location.hash !== sourceRoute) return;
      saved.set(task.id, {
        title: label.slice(0, 60),
        prompt: label,
        request: body,
      });
      navigate("/session/" + encodeURIComponent(task.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="home-shell">
      <Header />
      <main className="home">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            const next = e.target.files?.[0];
            if (next) select(next);
            e.target.value = "";
          }}
        />
        <div className="hero">
          <div className="hero-copy">
            <h1>
              <span className="hero-line">将截图转为</span>
              <span className="hero-line">可编辑的流程图</span>
            </h1>
            <section
              className={
                "drop" +
                (drag ? " dragging" : "") +
                (selectedName || writing ? " drop--card" : "")
              }
              aria-label="上传或粘贴图片"
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setDrag(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (!busy && e.dataTransfer.files[0])
                  select(e.dataTransfer.files[0]);
              }}
            >
              {writing ? (
                <div className="write">
                  <textarea
                    autoFocus
                    aria-label="流程描述"
                    placeholder="请粘贴第二章 建设项目工程分析 中的【工艺流程】部分的文字"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <div className="write-actions">
                    <button
                      className="primary"
                      disabled={busy || !text.trim()}
                      onClick={() => void submit()}
                    >
                      {busy ? "正在提交…" : "生成流程图"}
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        setWriting(false);
                        setError("");
                      }}
                    >
                      返回上传图片
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {selectedPreview && (
                    <img
                      className="upload-preview"
                      src={selectedPreview}
                      alt="待转换图片预览"
                    />
                  )}
                  <button ref={startButton}
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      selectedName ? void submit() : input.current?.click()
                    }
                  >
                    {busy ? "正在提交…" : selectedName ? "开始转换" : "上传图片"}
                  </button>
                  {selectedName ? (
                    <div className="hint">
                      <span>{selectedName}</span>{" "}
                      <button
                        type="button"
                        className="text-link"
                        disabled={busy}
                        onClick={() => input.current?.click()}
                      >
                        更换
                      </button>
                    </div>
                  ) : (
                    <p className="hint">或直接粘贴截图　Ctrl+V / ⌘V</p>
                  )}
                  <button
                    type="button"
                    className="text-link mode-link"
                    disabled={busy}
                    onClick={() => {
                      setWriting(true);
                      setError("");
                    }}
                  >
                    用文字生成流程图
                  </button>
                </>
              )}
            </section>
            {error && (
              <p className="problem" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="notes">
          <span>
            图片和文字将发送至 DeepSeek，图件将在 diagrams.net 中打开。结果保留 24 小时，请及时下载。
          </span>
        </div>
      </main>
    </div>
  );
}

function Workspace({
  id,
  draft,
}: {
  id: string;
  draft?: StartingChat;
}) {
  const [chatPercent, setChatPercent] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const clampSplit = (n: number) => Math.max(20, Math.min(80, n));
  const initial = saved.get(id);
  const [restoredTitle, setRestoredTitle] = useState("");
  const title = draft?.title || initial?.title || restoredTitle || "流程图";
  const [notes, setNotes] = useState<Note[]>(
    draft || initial ? [{ role: "user", text: (draft ?? initial)!.prompt }] : [],
  );
  const [diagram, setDiagram] = useState<Diagram>();
  const [run, setRun] = useState(draft ? "" : id);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [connected, setConnected] = useState(true);
  const [thinking, setThinking] = useState(true);
  const [search, setSearch] = useState(true);
  const [stopping, setStopping] = useState(false);
  const [preview, setPreview] = useState<Diagram>();
  const [undo, setUndo] = useState<{ before: string; after: string }>();
  const beforeEdit = useRef<string>(undefined);
  const captureUndo = useRef<string>(undefined);
  const editor = useRef<EditorHandle>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const previousAnswer = useRef<Note | undefined>(undefined);
  const pinned = useRef(true);
  useEffect(() => {
    if (!draft) return;
    let active = true;
    void draft.result.then(result => {
      if (!active || location.hash !== "#/new/" + id) return;
      if ("error" in result) {
        setError(result.error);
        return;
      }
      saved.set(result.id, { title, prompt: draft.prompt, request: draft.request });
      starting.delete(id);
      location.replace("#/session/" + result.id);
    });
    return () => { active = false; };
  }, [draft, id, title]);
  useEffect(() => {
    if (pinned.current) bottom.current?.scrollIntoView({ block: "end" });
  }, [notes, run, error]);
  useEffect(() => {
    if (!run) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let cursor = 0;
    let terminal = false;
    const follow = async () => {
      try {
        if (!terminal) {
          for await (const event of taskEvents(run, cursor, abort.signal)) {
            if (abort.signal.aborted) return;
            cursor++;
            setConnected(true);
            if (event.type === "preview") {
              setPreview({ xml: event.text });
              continue;
            }
            setNotes((previous) => appendEvent(previous, run, event));
            if (event.type === "done" || event.type === "failed") {
              terminal = true;
              break;
            }
          }
          if (!terminal) throw new Error("连接已中断。");
        }
        const task = await api<Task>("tasks/" + encodeURIComponent(run), {
          signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        setConnected(true);
        setRun("");
        setStopping(false);
        if (task.diagram_title) setRestoredTitle(task.diagram_title);
        else if (task.mermaid && task.created_at) setRestoredTitle(processTitle(Number(task.created_at) * 1000));
        setPreview(undefined);
        if (task.status === "failed") {
          const prior = previousAnswer.current;
          if (prior) {
            setNotes((previous) => [...previous.slice(0, -1), prior]);
            previousAnswer.current = undefined;
          }
          setError(task.error || "生成失败，请稍后重试。");
          return;
        }
        previousAnswer.current = undefined;
        if (task.unchanged && editor.current) return;
        if (!task.xml && !task.mermaid) {
          setError("任务没有返回可编辑图件。");
          return;
        }
        setReady(false);
        setDiagram(task.xml ? { xml: task.xml } : { mermaid: task.mermaid! });
        captureUndo.current = beforeEdit.current;
        setUndo(undefined);
      } catch (e) {
        if (abort.signal.aborted) return;
        if (e instanceof HttpError && [404, 410].includes(e.status)) {
          setError(e.message);
          setRun("");
          setPreview(undefined);
          setStopping(false);
        } else {
          setConnected(false);
          timer = setTimeout(follow, 1800);
        }
      }
    };
    void follow();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [run]);
  async function modify(retry?: Submission) {
    const message = text.trim();
    if (run || sending || (!retry && (!message || !ready || !diagram))) return;
    setSending(true);
    setError("");
    try {
      const sourceRoute = location.hash;
      let body: Submission;
      if (retry && retry.kind !== "edit") body = { ...retry };
      else {
        const live = editor.current!;
        const [xml, selected] = await Promise.all([
          live.read(),
          live.selection(),
        ]);
        body = retry
          ? { ...retry, xml }
          : {
              kind: "edit",
              text: message,
              xml,
              ...selected,
              history: historyMessages(notes),
            };
      }
      if (body.kind === "edit" && title.startsWith("工艺流程图-")) body.diagram_title = title;
      beforeEdit.current = body.kind === "edit" ? body.xml : undefined;
      body.request_id = crypto.randomUUID();
      body.reasoning_effort = thinking ? "high" : "off";
      body.web_search = search;
      const task = await submitTask(body);
      if (location.hash !== sourceRoute) return;
      const prompt = body.kind === "image" ? title : body.text;
      if (retry) {
        previousAnswer.current = notes.at(-1);
        setNotes((v) => v.slice(0, -1));
      } else {
        setNotes((v) => [...v, { role: "user", text: prompt }]);
        setText("");
      }
      pinned.current = true;
      setConnected(true);
      setRun(task.id);
      saved.set(task.id, { title, prompt, request: body });
      history.replaceState(
        null,
        "",
        "#/session/" + encodeURIComponent(task.id),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  }
  async function stop() {
    setStopping(true);
    try {
      await api("tasks/" + encodeURIComponent(run) + "/stop", post({}));
    } catch (e) {
      setError(errorText(e));
      setStopping(false);
    }
  }
  async function changeReady(value: boolean) {
    const before = captureUndo.current;
    if (value && before && editor.current) {
      captureUndo.current = undefined;
      try {
        setUndo({ before, after: await editor.current.read() });
      } catch (e) {
        setError(errorText(e));
      }
    }
    setReady(value);
  }
  async function undoEdit() {
    if (!undo || !editor.current) return;
    setSending(true);
    try {
      const current = await editor.current.read();
      if (current === undo.after) {
        setReady(false);
        setDiagram({ xml: undo.before });
        setError("");
      } else setError("画布上有后续修改，已为您保留。");
      setUndo(undefined);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  }
  async function download() {
    if (!ready && diagram && "xml" in diagram) {
      downloadXml(diagram.xml, title);
      return;
    }
    if (!editor.current) return;
    try {
      downloadXml(await editor.current.read(), title);
    } catch (e) {
      setError(errorText(e));
    }
  }
  const waiting = Boolean(run || sending || (draft && !error));
  const latest = notes.at(-1);
  const showingThought =
    latest?.role === "run" &&
    latest.status === "running" &&
    latest.blocks.at(-1)?.type === "thinking";
  return (
    <div className="workspace">
      <header className="bar">
        <a href="#/" className="back">
          <ArrowLeft size={17} />
          首页
        </a>
        <strong>{title}</strong>
        <div className="bar-actions">
          <a
            className="client-link"
            href="https://github.com/jgraph/drawio-desktop/releases/latest"
            target="_blank"
            rel="noopener"
          >
            drawio客户端下载
          </a>
          {undo && (
            <button
              className="download"
              disabled={!ready || waiting}
              onClick={undoEdit}
              title="撤销上次改图"
            >
              <ArrowCounterClockwise size={16} />
              撤销改图
            </button>
          )}
          <button
            disabled={!diagram || (!ready && !("xml" in diagram)) || waiting}
            className="download"
            onClick={download}
          >
            <ArrowDown size={16} />
            {diagram && !ready && "xml" in diagram ? "下载生成稿" : "下载图件"}
          </button>
        </div>
      </header>
      <main className={"panes" + (dragging ? " resizing" : "")}
        style={chatPercent === undefined ? undefined : { "--chat-width": chatPercent + "%" } as CSSProperties}>
        <aside className="chat">
          <div
            className="messages"
            onScroll={(e) => {
              const panel = e.currentTarget;
              pinned.current =
                panel.scrollHeight - panel.scrollTop - panel.clientHeight < 60;
            }}
          >
            {notes.map((note, i) => {
              const request =
                note.role === "run" && i === notes.length - 1
                  ? saved.get(note.id)?.request
                  : undefined;
              return (
                <ChatNote
                  key={i}
                  note={note}
                  onRetry={
                    request && !waiting ? () => void modify(request) : undefined
                  }
                />
              );
            })}
            {waiting && connected && !showingThought && (
              <ChatRunning paused={false} />
            )}
            {waiting && !connected && (
              <p className="working" role="status">
                连接中断，正在恢复…
              </p>
            )}
            {error && (
              <p className="problem" role="alert">
                {error}
              </p>
            )}
            <div ref={bottom} />
          </div>
          <form
            className={inputCss.card + " composer"}
            onSubmit={(e) => {
              e.preventDefault();
              void modify();
            }}
          >
            <textarea
              aria-label="修改要求"
              placeholder="输入消息，或选中图形后描述修改…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className="composer-tools">
              <ChatModes
                thinking={thinking}
                search={search}
                disabled={waiting}
                onThinking={() => setThinking(!thinking)}
                onSearch={() => setSearch(!search)}
              />
              {run ? (
                <button
                  className="send"
                  type="button"
                  aria-label="停止生成"
                  disabled={stopping}
                  onClick={() => void stop()}
                >
                  <Stop size={16} weight="fill" />
                </button>
              ) : (
                <button
                  className="send"
                  type="submit"
                  aria-label="发送修改要求"
                  disabled={!diagram || !ready || !text.trim() || waiting}
                >
                  <ArrowUp size={18} weight="bold" />
                </button>
              )}
            </div>
          </form>
        </aside>
        <div className="pane-divider" role="separator" aria-label="调整会话和画布宽度"
          aria-orientation="vertical" aria-valuemin={20} aria-valuemax={80}
          aria-valuenow={Math.round(chatPercent ?? clampSplit(Math.min(500, Math.max(320, window.innerWidth * 0.27)) / window.innerWidth * 100))}
          tabIndex={0}
          onPointerDown={e => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
          }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
            setChatPercent(clampSplit((e.clientX - bounds.left) * 100 / bounds.width));
          }}
          onLostPointerCapture={() => setDragging(false)}
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setChatPercent(clampSplit(Number(e.currentTarget.getAttribute("aria-valuenow")) + (e.key === "ArrowLeft" ? -2 : 2)));
          }}
        />
        {diagram || preview ? (
          <Editor
            diagram={(diagram ?? preview)!}
            title={title}
            handle={editor}
            locked={waiting || !ready || !diagram}
            onReady={changeReady}
            onSave={(xml) => downloadXml(xml, title)}
          />
        ) : (
          <div className="empty-canvas">
            <Monitor size={42} weight="light" />
            <span>{run ? "图件生成后将在这里打开" : "尚无可编辑图件"}</span>
          </div>
        )}
      </main>
    </div>
  );
}

function App() {
  const [path, setPath] = useState(location.hash.slice(1) || "/");
  useEffect(() => {
    const listener = () => setPath(location.hash.slice(1) || "/");
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  const route = /^\/(session|new)\/([A-Za-z0-9_-]+)$/.exec(path);
  const draft = route?.[1] === "new" ? starting.get(route[2]) : undefined;
  if (route && (route[1] !== "new" || draft))
    return (
      <Workspace
        key={path}
        id={route[2]}
        draft={draft}
      />
    );
  return (
    <Home />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
