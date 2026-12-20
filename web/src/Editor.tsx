import { forDrawioImport, styleImportedDiagram } from "./diagram-style.js";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";

const origin = "https://embed.diagrams.net";
const editorUrl =
  origin +
  "/?embed=1&proto=json&configure=1&ui=kennedy&lang=zh&spin=1&offline=1&grid=0&noExitBtn=1&noSaveBtn=1&libraries=1&sidebar=0&format=0";
export type Diagram = { xml: string } | { mermaid: string };
export type EditorHandle = {
  read: () => Promise<string>;
  selection: () => Promise<{
    selected_ids?: string[];
    selected_page_id?: string;
  }>;
};
type EditorReply = {
  event?: string;
  message?: { requestId?: number };
  error?: unknown;
  xml?: string;
  data?: { pages: { id?: string; cells: { id: string; type: string }[] }[] };
};
type Pending = {
  resolve: (reply: EditorReply) => void;
  reject: (error: Error) => void;
};

export function Editor({
  diagram,
  title,
  handle,
  locked,
  onReady,
  onSave,
}: {
  diagram: Diagram;
  title: string;
  handle: Ref<EditorHandle>;
  locked: boolean;
  onReady: (ready: boolean) => void;
  onSave: (xml: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef(new Map<number, Pending>());
  const serial = useRef(0);
  const synchronize = useRef<() => void>(undefined);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ diagram, title, onReady, onSave, locked });
  latest.current = { diagram, title, onReady, onSave, locked };

  function post(payload: object) {
    frame.current?.contentWindow?.postMessage(JSON.stringify(payload), origin);
  }
  function request(payload: object) {
    return new Promise<EditorReply>((resolve, reject) => {
      const id = ++serial.current;
      const timer = window.setTimeout(() => {
        pending.current.delete(id);
        reject(new Error("读取画布超时，请稍后重试。"));
      }, 12000);
      pending.current.set(id, {
        resolve(reply) {
          clearTimeout(timer);
          resolve(reply);
        },
        reject(error) {
          clearTimeout(timer);
          reject(error);
        },
      });
      post({ ...payload, requestId: id });
    });
  }
  useImperativeHandle(
    handle,
    () => ({
      async read() {
        const reply = await request({ action: "export", format: "xml" });
        if (!reply.xml) throw new Error("编辑器未能导出图件，请重试。");
        return reply.xml;
      },
      async selection() {
        const reply = await request({
          action: "export",
          format: "json",
          selection: 1,
          allPages: 0,
        });
        const [page] = reply.data!.pages;
        const ids = page.cells
          .filter((cell) => cell.type !== "layer")
          .map((cell) => cell.id);
        return { selected_ids: ids, selected_page_id: page.id };
      },
    }),
    [],
  );
  useEffect(() => {
    const requests = pending.current;
    let initialized = false;
    let styled: Diagram | undefined;
    let loaded: Diagram | undefined;
    let applying: Diagram | undefined;
    let timer: ReturnType<typeof setTimeout>;
    function armTimeout() {
      clearTimeout(timer);
      timer = setTimeout(() => setError("编辑器暂时未能加载图件。"), 45000);
    }
    function sync() {
      const { diagram, title } = latest.current;
      if (!initialized || applying || diagram === loaded) return;
      applying = diagram;
      latest.current.onReady(false);
      armTimeout();
      if (loaded && "xml" in diagram)
        post({ action: "merge", xml: diagram.xml });
      else
        post({
          action: "load",
          title,
          ...("xml" in diagram
            ? diagram
            : { descriptor: { format: "mermaid", data: forDrawioImport(diagram.mermaid), wrap: true } }),
          modified: 0,
          noSaveBtn: 1,
          noExitBtn: 1,
        });
    }
    synchronize.current = sync;
    latest.current.onReady(false);
    setError("");
    armTimeout();
    async function receive(event: MessageEvent) {
      if (
        event.origin !== origin ||
        event.source !== frame.current?.contentWindow ||
        typeof event.data !== "string"
      )
        return;
      let data: EditorReply;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!data) return;
      const id = data.message?.requestId;
      if (id !== undefined) {
        const waiter = requests.get(id);
        requests.delete(id);
        if (data.error) waiter?.reject(new Error("读取画布失败，请重试。"));
        else waiter?.resolve(data);
        return;
      }
      if (data.event === "configure")
        post({
          action: "configure",
          config: { defaultGridEnabled: false, defaultPageVisible: true },
        });
      if (data.event === "init") {
        initialized = true;
        sync();
      }
      if (
        data.event === "load" ||
        data.event === "merge" ||
        data.event === "error"
      ) {
        clearTimeout(timer);
        if (data.error || data.event === "error") {
          const failed = applying;
          applying = undefined;
          if (failed !== latest.current.diagram) {
            sync();
            return;
          }
          setError("图件加载失败，请重新打开。");
          return;
        }
        if (applying && "mermaid" in applying && styled !== applying) {
          styled = applying;
          armTimeout();
          try {
            const reply = await request({ action: "export", format: "xml" });
            post({ action: "load", xml: styleImportedDiagram(reply.xml!), title: latest.current.title, modified: 0, noSaveBtn: 1, noExitBtn: 1 });
          } catch {
            clearTimeout(timer);
            setError("流程图样式导入失败，请重新加载。");
          }
          return;
        }
        const first = !loaded;
        loaded = applying;
        applying = undefined;
        setError("");
        if (first) post({ action: "fit", border: 20, maxScale: 1 });
        if (latest.current.diagram !== loaded) sync();
        else latest.current.onReady(true);
      }
      if (data.event === "save" && data.xml && !latest.current.locked)
        latest.current.onSave(data.xml);
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      synchronize.current = undefined;
      clearTimeout(timer);
      for (const request of requests.values())
        request.reject(new Error("已离开画布。"));
      requests.clear();
    };
  }, [attempt]);
  useEffect(() => synchronize.current?.(), [diagram]);
  return (
    <section className="editor-pane" aria-label="Draw.io 图件编辑器">
      <iframe
        key={attempt}
        ref={frame}
        inert={locked}
        src={editorUrl}
        title="Draw.io 编辑器"
        referrerPolicy="no-referrer"
        allow="clipboard-read; clipboard-write; fullscreen"
      />
      {error && (
        <div className="editor-feedback" role="alert">
          {error}{" "}
          <button className="text-link" onClick={() => setAttempt(attempt + 1)}>
            重新加载
          </button>
        </div>
      )}
    </section>
  );
}
