import { useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Brain, Globe, ArrowClockwise, Wrench } from "@phosphor-icons/react";
import { createTranslator } from "./vendor/deepseek-harness/ui-slots/client";
import { zh } from "./vendor/deepseek-harness/ui-chat/client/locale";
import { ChatGroupSeat } from "./vendor/deepseek-harness/ui-chat/client/chat/ChatGroupSeat";
import { RunningStatus } from "./vendor/deepseek-harness/ui-chat/client/chat/RunningStatus";
import { TurnProcessBar } from "./vendor/deepseek-harness/ui-chat/client/chat/TurnProcessBar";
import { MessageIconActions } from "./vendor/deepseek-harness/ui-chat/client/chat/MessageIconActions";
import { ToolRow } from "./vendor/deepseek-harness/ui-tool/client/tool/components/ToolRow";
import { UserMessageBubble } from "./vendor/deepseek-harness/ui-primitives/client/UserMessageBubble";
import { installIconSprite } from "./vendor/deepseek-harness/ui-theme/client/icon-sprite";
import "./vendor/deepseek-harness/ui-theme/styles/base.css";
import "./vendor/deepseek-harness/ui-theme/styles/design-platform.css";
import actionCss from "./vendor/deepseek-harness/ui-chat/client/chat/MessageIconActions.module.css";
import "./chat-controls.css";
import type { Message } from "./api";
import type { RunEvent } from "./stream";

installIconSprite();
const t = createTranslator({
  ...zh,
  copy: "复制",
  copied: "已复制",
  "message.stepProcess.done.write": "图件操作",
  "row.output": "输出",
  "row.preparing": "正在准备",
  "row.stopped": "已停止",
  "row.inspect": "查看详情",
  "row.running": "运行中",
  "row.failed": "失败",
});
type Tool = {
  name: string;
  title: string;
  callId?: string;
  output?: string;
  failed?: boolean;
};
type Block =
  | { type: "process"; steps: Tool[] }
  | { type: "text" | "thinking"; text: string };
export type Note =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string }
  | {
      role: "run";
      id: string;
      blocks: Block[];
      sources: { title: string; url: string }[];
      usage?: string;
      elapsedMs?: number;
      status: "running" | "done" | "failed";
    };

export function appendEvent(
  notes: Note[],
  id: string,
  event: RunEvent,
): Note[] {
  const last = notes.at(-1);
  const existing = last?.role === "run" && last.id === id;
  const turn: Extract<Note, { role: "run" }> = existing
    ? { ...last, blocks: [...last.blocks] }
    : { role: "run", id, status: "running", blocks: [], sources: [] };
  const block = turn.blocks.at(-1);
  if (event.type === "done" || event.type === "failed") {
    turn.status = event.type;
    turn.elapsedMs = event.elapsed_ms;
  } else if (event.type === "usage") turn.usage = event.text;
  else if (event.type === "source") {
    const url = event.url;
    if (
      url &&
      URL.canParse(url) &&
      new URL(url).protocol === "https:" &&
      !turn.sources.some((s) => s.url === url)
    ) {
      turn.sources = [...turn.sources, { title: event.text, url }];
    }
  } else if (event.type === "text" || event.type === "thinking") {
    if (block?.type === event.type)
      turn.blocks[turn.blocks.length - 1] = {
        type: event.type,
        text: block.text + event.text,
      };
    else turn.blocks.push({ type: event.type, text: event.text });
  } else if (event.type === "tool_end") {
    for (const [index, group] of turn.blocks.entries()) {
      if (group.type !== "process") continue;
      const i = group.steps.findIndex(
        (s) =>
          s.name === event.tool &&
          s.callId === event.call_id &&
          s.output === undefined,
      );
      if (i === -1) continue;
      const steps = [...group.steps];
      steps[i] = {
        ...steps[i],
        output: event.text,
        failed: event.failed,
      };
      turn.blocks[index] = { type: "process", steps };
      break;
    }
  } else {
    const steps: Tool[] = block?.type === "process" ? [...block.steps] : [];
    steps.push({
      name: event.tool || "",
      callId: event.call_id,
      title: event.text,
    });
    const group: Block = { type: "process", steps };
    if (block?.type === "process") turn.blocks[turn.blocks.length - 1] = group;
    else turn.blocks.push(group);
  }
  return [...(existing ? notes.slice(0, -1) : notes), turn];
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (line.current) line.current.scrollLeft = line.current.scrollWidth;
  }, [text, live]);

  if (live)
    return (
      <div className="thought-line" aria-label="思考过程">
        <Brain size={15} aria-hidden="true" />
        <span data-thinking-stream="" ref={line}>
          {text}
        </span>
      </div>
    );
  if (text === "正在思考") return <p className="thought-line">已结束思考</p>;
  return (
    <details className="thought-detail" data-thinking-detail="">
      <summary>思考过程</summary>
      <p>{text}</p>
    </details>
  );
}

function Process({
  steps: tools,
  closed,
  hidden,
  failed,
}: {
  steps: Tool[];
  closed: boolean;
  hidden: boolean;
  failed: boolean;
}) {
  const [open, setOpen] = useState(true);
  const active = tools.find((tool) => tool.output === undefined);
  const searches = tools.filter((tool) => tool.name === "search_web").length;
  const counts: { kind: "webSearch" | "write"; count: number }[] = [];
  if (searches) counts.push({ kind: "webSearch", count: searches });
  if (tools.length > searches)
    counts.push({ kind: "write", count: tools.length - searches });

  return (
    <ChatGroupSeat
      groupKey="process"
      closed={closed}
      open={open}
      onToggle={() => setOpen(!open)}
      hidden={hidden}
      summary={{
        counts,
        running: active
          ? active.name === "search_web"
            ? "webSearch"
            : "write"
          : undefined,
        runningDetail: active?.title || "",
      }}
      t={t}
    >
      {tools.map((s, i) => (
        <ToolRow
          key={i}
          toolName={s.name}
          variant={s.name === "search_web" ? "search" : "write"}
          icon={
            s.name === "search_web" ? <Globe size={14} /> : <Wrench size={14} />
          }
          title={s.title}
          summary=""
          detailText={s.output}
          state={
            s.failed
              ? "error"
              : s.output !== undefined
                ? "ok"
                : failed
                  ? "stopped"
                  : "running"
          }
          t={t}
        />
      ))}
    </ChatGroupSeat>
  );
}

export function ChatRunning({ paused }: { paused: boolean }) {
  return <RunningStatus elapsedMs={0} paused={paused} t={t} />;
}

export function historyMessages(notes: Note[]): Message[] {
  const history: Message[] = [];
  let question = "";
  for (const note of notes) {
    if (note.role === "user") {
      question = note.text.slice(-30000);
    } else if (question && note.role === "run" && note.status === "done") {
      const answer = note.blocks
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      if (answer) {
        history.push(
          { role: "user", content: question },
          { role: "assistant", content: answer.slice(-30000) },
        );
      }
      question = "";
    }
  }
  return history.slice(-24);
}
export function ChatModes({
  thinking,
  search,
  disabled,
  onThinking,
  onSearch,
}: {
  thinking: boolean;
  search: boolean;
  disabled: boolean;
  onThinking: () => void;
  onSearch: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className="v2-search-toggle"
        aria-pressed={thinking}
        disabled={disabled}
        onClick={onThinking}
      >
        <Brain size={16} />
        深度思考
      </button>
      <button
        type="button"
        className="v2-search-toggle"
        aria-pressed={search}
        disabled={disabled}
        onClick={onSearch}
      >
        <Globe size={16} />
        启用互联网搜索
      </button>
    </>
  );
}
export function ChatNote({
  note,
  onRetry,
}: {
  note: Note;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(true);
  if (note.role === "user")
    return (
      <div className="user-note">
        <UserMessageBubble>{note.text}</UserMessageBubble>
        <MessageIconActions text={note.text} clock="start" t={t} />
      </div>
    );
  if (note.role === "assistant") return <p className="message">{note.text}</p>;
  const finished = note.status !== "running";
  const toolCount = note.blocks.reduce(
    (total, b) => total + (b.type === "process" ? b.steps.length : 0),
    0,
  );
  const hasSteps = note.blocks.some((b) => b.type !== "text");
  const answer = note.blocks
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
  return (
    <article className="run-note" data-chat-transcript="">
      {finished && (
        <TurnProcessBar
          elapsedMs={note.elapsedMs}
          status={note.status === "done" ? "done" : "error"}
          hasSteps={hasSteps}
          toolCallCount={toolCount}
          open={open}
          onToggle={() => setOpen(!open)}
          t={t}
        />
      )}
      {note.blocks.map((b, i) =>
        b.type === "thinking" ? (
          open && (
            <Thinking
              key={i}
              text={b.text}
              live={!finished && i === note.blocks.length - 1}
            />
          )
        ) : b.type === "process" ? (
          <Process
            key={i}
            steps={b.steps}
            closed={finished || i < note.blocks.length - 1}
            failed={note.status === "failed"}
            hidden={!open}
          />
        ) : (
          <div key={i} className="answer-markdown">
            <Markdown
              remarkPlugins={[remarkGfm]}
              skipHtml
              disallowedElements={["img"]}
            >
              {b.text}
            </Markdown>
          </div>
        ),
      )}
      {finished && note.status === "done" && !answer && (
        <p className="message">图件已生成，可以在右侧直接编辑。</p>
      )}
      {note.sources.length > 0 && (
        <details className="v2-sources">
          <summary>网页来源（{note.sources.length}）</summary>
          <ul>
            {note.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  <span>{s.title}</span>
                  <small>{new URL(s.url).hostname}</small>
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {finished && (
        <MessageIconActions
          text={
            answer ||
            (note.status === "done"
              ? "图件已生成，可以在右侧直接编辑。"
              : "生成失败")
          }
          clock="end"
          t={t}
          extraActions={
            onRetry && (
              <button
                type="button"
                className={actionCss.action}
                title="重新生成"
                aria-label="重新生成"
                onClick={onRetry}
              >
                <ArrowClockwise size={16} />
              </button>
            )
          }
          usageAction={
            note.usage && (
              <small className="token-usage">
                用量 {Number(note.usage).toLocaleString()} tokens
              </small>
            )
          }
        />
      )}
    </article>
  );
}
