import { useEffect, useRef, useState, type FormEvent } from "react";
import { followRun, pocRequest, type ToolTrace, type View } from "../api/poc";

const samples = [
  "查询 2024 年德国市场收入依赖度最高的测试企业。",
  "找出 2024 年德国市场收入依赖度排名第一的测试企业，并进一步查询它的详细信息。",
  "查询 2024 年 ZZ 市场收入排名，并说明是否有可用数据。",
];
const titles: Record<string, string> = {
  running: "执行中", completed: "已完成", failed: "运行失败", cancelled: "已取消",
  timed_out: "运行超时", budget_exceeded: "达到执行上限", error: "失败", ok: "成功", no_data: "无数据",
};
const errors: Record<string, string> = {
  RUN_BUSY: "已有任务运行，请稍后重试。", SESSION_NOT_FOUND: "会话已失效，请新建会话。",
  MODEL_NOT_CONFIGURED: "MiMo 尚未配置。", MODEL_AUTH_FAILED: "MiMo 鉴权失败。",
  MODEL_RATE_LIMIT: "MiMo 达到调用限制。", MODEL_TIMEOUT: "MiMo 响应超时。",
  MODEL_STREAM_FAILED: "MiMo 响应流异常。", MODEL_UNAVAILABLE: "MiMo 服务不可用。",
  UPSTREAM_TIMEOUT: "FastAPI 请求超时。", UPSTREAM_UNAVAILABLE: "FastAPI 服务不可用。",
  INVALID_RESPONSE: "FastAPI 响应格式异常。", DATABASE_ERROR: "Mock 数据库不可用。",
  QUERY_TIMEOUT: "SQLite 查询超时。", TOOL_REJECTED: "工具或参数未通过校验。",
};
const number = new Intl.NumberFormat("zh-CN");

function resultLabel(tool: ToolTrace) {
  return tool.toolName === "query_test_companies" ? "企业排名" : "企业详情";
}

function Results({ tools }: { tools: ToolTrace[] }) {
  return <section className="panel poc-results" aria-label="结构化结果">
    <div className="toolbar"><h2>结构化结果</h2><span className="poc-muted">虚构测试数据</span></div>
    {tools.every(tool => !tool.result) && <p className="poc-empty">暂无查询结果</p>}
    {tools.filter(tool => tool.result).map(tool => <div className="poc-result" key={tool.toolCallId}>
      <h3>{resultLabel(tool)} · {titles[tool.result!.status] ?? tool.result!.status}</h3>
      {!tool.result!.data.length ? <p>{tool.result!.status === "no_data" ? "未查询到记录" : errors[tool.code ?? ""] ?? "请查看工具执行记录"}</p> :
        <div className="poc-table"><table>
          <thead><tr><th>企业</th><th>市场 / 年度</th><th>当地收入</th><th>总营业收入</th><th>占比</th><th>Mock Evidence ID</th></tr></thead>
          <tbody>{tool.result!.data.map(row => <tr key={row.company_id} data-company={row.company_id}>
            <th scope="row">{row.company_name}<small>{row.company_id}</small></th>
            <td>{row.market_code} / {row.fiscal_year}</td>
            <td>{number.format(row.regional_revenue)} {row.unit}<small>{row.currency}</small></td>
            <td>{number.format(row.total_revenue)} {row.unit}<small>{row.currency}</small></td>
            <td>{row.revenue_ratio === null ? "—" : row.revenue_ratio + "%"}</td>
            <td>{row.evidence_id}<small>{tool.result!.evidence.find(item => item.evidence_id === row.evidence_id)?.source_document}</small></td>
          </tr>)}</tbody>
        </table></div>}
    </div>)}
  </section>;
}

export default function AgentPoc({ agent, finance }: { agent: string; finance: string }) {
  const [model, setModel] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [session, setSession] = useState<string>();
  const [messages, setMessages] = useState<{ prompt: string; run: View }[]>([]);
  const [active, setActive] = useState<string>();
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState("");
  const submitLock = useRef(false);
  const attempt = useRef<{ sessionId: string; prompt: string; requestId: string } | undefined>(undefined);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => { void pocRequest<{ model: string | null }>("/api/poc/config").then(data => setModel(data.model)).catch(() => {}); }, [agent]);
  useEffect(() => {
    if (!active) return;
    return followRun(active, view => {
      setMessages(items => items.map(entry => entry.run.runId === view.runId ? { ...entry, run: view } : entry));
      if (view.status !== "running") { setActive(undefined); setCancelling(false); }
    }, setNotice);
  }, [active]);
  useEffect(() => { threadEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt || active || submitLock.current) return;
    submitLock.current = true;
    setPending(true);
    setNotice("");
    try {
      const sessionId = session ?? (await pocRequest<{ sessionId: string }>("/api/sessions", "POST")).sessionId;
      setSession(sessionId);
      const previous = attempt.current;
      const requestId = previous?.sessionId === sessionId && previous.prompt === prompt ? previous.requestId : crypto.randomUUID();
      attempt.current = { sessionId, prompt, requestId };
      const { runId } = await pocRequest<{ runId: string }>(`/api/sessions/${sessionId}/runs`, "POST", { prompt, requestId });
      attempt.current = undefined;
      const run = { runId, status: "running", text: "", tools: [], sequence: 0 };
      setMessages(items => [...items.slice(-11), { prompt, run }]);
      setDraft("");
      setActive(runId);
    } catch (error) {
      setNotice(errors[(error as Error).message] ?? "提交失败，请检查本地服务后重试。");
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  async function cancel() {
    if (!active || cancelling) return;
    setCancelling(true);
    try { await pocRequest(`/api/runs/${active}/cancel`, "POST"); }
    catch { setCancelling(false); setNotice("取消请求失败，可以重试。"); }
  }

  const tools = messages.at(-1)?.run.tools ?? [];
  return <div className="poc">
    <div className="poc-status" aria-label="PoC 状态">
      <strong>STEP 02 / Agent PoC</strong><span>{model ?? "模型未确认"}</span>
      <span className="poc-mock">Mock Data · 虚构测试数据</span><span>Agent Server {agent}</span><span>FastAPI {finance}</span>
    </div>
    <div className="poc-grid">
      <section className="panel poc-chat" aria-label="对话">
        <div className="toolbar"><h2>对话</h2><button type="button" disabled={!!active || pending} onClick={() => {
          setSession(undefined); setMessages([]); setNotice(""); setDraft(""); attempt.current = undefined;
        }}>新建会话</button></div>
        <div className="poc-thread">
          {!messages.length && <p className="poc-empty">暂无消息</p>}
          {messages.map(({ prompt, run }) => <div className="poc-turn" key={run.runId}>
            <div className="poc-message"><strong>你</strong><p>{prompt}</p></div>
            <div className="poc-message" data-run-status={run.status}><strong>FinScope · {titles[run.status] ?? run.status}</strong>
              {run.text && <p data-agent-answer>{run.text}</p>}
              {run.code && <p className="poc-muted">{errors[run.code] ?? run.code}</p>}
            </div>
          </div>)}
          <div ref={threadEnd} />
        </div>
        <form className="poc-input" onSubmit={event => void submit(event)}>
          <div className="poc-presets" aria-label="快捷问题">
            {["依赖度排名", "排名及详情", "查询无数据"].map((label, i) => <button type="button" key={label} onClick={() => setDraft(samples[i])}>{label}</button>)}
          </div>
          <label htmlFor="poc-prompt">测试问题</label>
          <textarea id="poc-prompt" rows={3} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} />
          <div className="poc-input-actions"><span className="poc-muted">{notice || "会话保存在本地服务内存，重启后清空"}</span>
            <button type="button" disabled={!active || cancelling} onClick={() => void cancel()}>{cancelling ? "停止中" : "停止"}</button>
            <button type="submit" className="poc-primary" disabled={!!active || pending || !draft.trim()}>发送</button></div>
        </form>
      </section>
      <section className="panel poc-trace" aria-label="工具执行">
        <div className="toolbar"><h2>工具执行</h2></div>
        {!tools.length && <p className="poc-empty">暂无工具调用</p>}
        {tools.map(tool => <article key={tool.toolCallId} data-tool={tool.toolName}>
          <strong>{tool.toolName}</strong>
          <p>{titles[tool.status] ?? tool.status}{tool.durationMs === undefined ? "" : ` · ${Math.round(tool.durationMs)} ms`}</p>
          <pre>{JSON.stringify(tool.args, null, 2)}</pre>
          {tool.code && <p className="poc-muted">{errors[tool.code] ?? tool.code}</p>}
        </article>)}
      </section>
    </div>
    <Results tools={tools} />
  </div>;
}
