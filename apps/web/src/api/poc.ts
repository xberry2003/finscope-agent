export type Revenue = {
  company_id: string; company_name: string; market_code: string; fiscal_year: number;
  regional_revenue: number; total_revenue: number; revenue_ratio: string | null;
  currency: string; unit: string; evidence_id: string;
};

export type ToolTrace = {
  toolCallId: string; toolName: string; args: Record<string, string | number>;
  status: string; durationMs?: number; code?: string;
  result?: { status: string; data: Revenue[]; evidence: { evidence_id: string; source_document: string; pdf_page: number }[] };
};

export type View = {
  runId: string; status: string; text: string; tools: ToolTrace[]; sequence: number; code?: string;
};

export async function pocRequest<T>(path: string, method = "GET", data?: object): Promise<T> {
  const response = await fetch(path, {
    method, cache: "no-store", signal: AbortSignal.timeout(8000),
    ...(data ? { headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.code ?? "CONNECTION_FAILED");
  return result as T;
}

type StreamEvent = { runId: string; sequence: number; data: Record<string, unknown> };

export function followRun(runId: string, update: (view: View) => void, connection: (message: string) => void) {
  let view: View = { runId, status: "running", text: "", tools: [], sequence: 0 };
  let closed = false;
  let stream: EventSource | undefined;
  let retry: number | undefined;
  let recovering = false;
  let failures = 0;
  const path = `/api/runs/${runId}`;

  const connect = () => {
    if (closed) return;
    stream = new EventSource(`${path}/events?after=${view.sequence}`);
    stream.onopen = () => connection("");
    stream.onerror = () => { void recover(); };

    for (const type of ["accepted", "text_delta", "tool_started", "tool_finished", "run_finished"]) {
      stream.addEventListener(type, (message: MessageEvent<string>) => {
        if (closed) return;
        const event = JSON.parse(message.data) as StreamEvent;
        if (event.runId !== runId || event.sequence <= view.sequence) return;
        if (event.sequence !== view.sequence + 1) { void recover(); return; }
        failures = 0;
        const { data } = event;
        view = { ...view, sequence: event.sequence };
        if (type === "text_delta") view.text += String(data.delta);
        if (type === "tool_started") view.tools = [...view.tools, data as ToolTrace];
        if (type === "tool_finished") {
          view.tools = view.tools.map(tool => tool.toolCallId === data.toolCallId ? { ...tool, ...data } : tool);
        }
        if (type === "run_finished") {
          view.status = String(data.status);
          view.code = typeof data.code === "string" ? data.code : undefined;
          stream?.close();
        }
        update(view);
      });
    }
  };

  async function recover() {
    if (closed || recovering || view.status !== "running") return;
    recovering = true;
    stream?.close();
    connection("事件流已断开，正在恢复");
    try {
      const snapshot = await pocRequest<View>(path);
      if (closed) return;
      if (snapshot.sequence >= view.sequence) {
        view = snapshot;
        update(view);
      }
      failures = 0;
      if (view.status !== "running") { connection(""); return; }
    } catch (error) {
      if (closed) return;
      failures++;
      if (error instanceof Error && error.message === "RUN_NOT_FOUND" || failures >= 5) {
        connection("无法恢复运行状态。可以新建会话重试。");
        update({ ...view, status: "failed", code: "CONNECTION_FAILED" });
        return;
      }
    } finally {
      recovering = false;
    }
    if (!closed) retry = window.setTimeout(connect, 700);
  }

  connect();
  return () => {
    closed = true;
    stream?.close();
    window.clearTimeout(retry);
  };
}
