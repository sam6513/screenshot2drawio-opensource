export type Task = {
  id: string;
  status: "running" | "done" | "failed";
  created_at: number;
  diagram_title?: string;
  unchanged?: boolean;
  elapsed_ms?: number;
  xml?: string;
  mermaid?: string;
  error?: string;
};
export type Message = { role: "user" | "assistant"; content: string };
export type Submission = (
  | { kind: "image"; image: string }
  | { kind: "text"; text: string }
  | {
      kind: "edit";
      text: string;
      xml: string;
      selected_ids?: string[];
      selected_page_id?: string;
    }
) & {
  request_id?: string;
  diagram_title?: string;
  reasoning_effort?: "high" | "off";
  web_search?: boolean;
  history?: Message[];
};

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, {
    cache: "no-store",
    ...options,
  });
  const body = await response.json();
  if (!response.ok) {
    const message = body.error ?? body.message ?? body.detail;
    throw new HttpError(
      typeof message === "string" ? message : "服务暂时无法响应，请稍后重试。",
      response.status,
    );
  }
  return body;
}
export async function submitTask(body: Submission): Promise<{ id: string }> {
  const request = post(body);
  try {
    return await api("tasks", request);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return api("tasks", request);
  }
}
export const post = (data: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败，请稍后重试。";
