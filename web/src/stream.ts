import { HttpError } from "./api";

export type RunEvent = {
  type:
    | "preview"
    | "thinking"
    | "text"
    | "tool_start"
    | "tool_end"
    | "done"
    | "failed"
    | "source"
    | "usage";
  text: string;
  tool?: string;
  call_id?: string;
  url?: string;
  elapsed_ms?: number;
  failed?: boolean;
};

export async function* taskEvents(
  id: string,
  after: number,
  signal: AbortSignal,
): AsyncGenerator<RunEvent> {
  const response = await fetch(
    `/api/tasks/${encodeURIComponent(id)}/events?after=${after}`,
    {
      signal,
      cache: "no-store",
      headers: { Accept: "text/event-stream" },
    },
  );
  if (!response.ok) {
    const body = await response.json();
    throw new HttpError(
      body.message || body.detail || "暂时无法读取任务进度。",
      response.status,
    );
  }
  if (!response.body) throw new Error("会话连接已断开。");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer = (buffer + value).replaceAll("\r\n", "\n");
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) yield JSON.parse(data);
      }
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
