import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { followRun, pocRequest, type View } from "../api/poc";
import { regions, type Company, type RegionId } from "./data";
import ChatReplyActions from "./ChatReplyActions";
import "./workbench-chat.css";

const gap = 12;
const buttonHeight = 46;
const orbImage = `${import.meta.env.BASE_URL}brand/finscope-agent-orb.svg`;
const messageTime = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const fullMessageTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
const kinds: Record<string, string> = {
  get_workbench_panel: "工作台面板",
  query_test_companies: "SQLite 测试企业排名",
  get_test_company_details: "SQLite 测试企业详情",
};
const notices: Record<string, string> = {
  MODEL_NOT_CONFIGURED: "模型尚未配置。",
  MODEL_AUTH_FAILED: "模型鉴权失败。",
  MODEL_RATE_LIMIT: "模型调用已达上限，请稍后重试。",
  MODEL_TIMEOUT: "模型响应超时。",
  MODEL_UNAVAILABLE: "模型服务暂不可用。",
  RUN_BUSY: "已有 Agent 任务正在运行，请稍后重试。",
  SESSION_NOT_FOUND: "原会话已失效，请重新发送以开启新会话。",
  CONNECTION_FAILED: "无法恢复连接，请检查本地服务。",
};
const terminal: Record<string, string> = {
  cancelled: "已停止", timed_out: "回复超时", budget_exceeded: "已达到本次执行上限", failed: "回复失败",
};

type ChatContext = { companyId: string; year: number; region?: RegionId };
type Turn = { question: string; scope: string; context: ChatContext; sentAt: Date; retryOf?: string; run: View };
type Position = { x: number; y: number };
type Size = { width: number; height: number };
type Gesture = { pointer: number; x: number; y: number; moved: boolean };

function viewportSize() {
  return { width: document.documentElement.clientWidth, height: window.innerHeight };
}

function constrain(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export default function WorkbenchChat({ company, year, region, open, onOpenChange }: {
  company: Company; year: number; region?: RegionId; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [viewport, setViewport] = useState(viewportSize);
  const [position, setPosition] = useState<Position>();
  const [size, setSize] = useState<Size>({ width: 640, height: 540 });
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [active, setActive] = useState<string>();
  const [pending, setPending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [notice, setNotice] = useState("");
  const [stickToEnd, setStickToEnd] = useState(true);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const session = useRef<string>(undefined);
  const attempt = useRef<{ fingerprint: string; requestId: string }>(undefined);
  const locked = useRef(false);
  const dragged = useRef(false);
  const drag = useRef<(Gesture & { position: Position }) | undefined>(undefined);
  const resize = useRef<(Gesture & { size: Size }) | undefined>(undefined);
  const scope = `${company.name} · ${regions.find(item => item.id === region)?.name ?? "企业总览"} · ${year} 财年`;
  const maxWidth = viewport.width - gap * 2;
  const minWidth = Math.min(280, maxWidth);
  const width = constrain(size.width, minWidth, maxWidth);
  const anchor = position ?? { x: viewport.width - 16, y: viewport.height - 42 };
  const minX = gap + 128;
  const maxX = viewport.width - gap;
  const minY = buttonHeight + gap;
  const x = constrain(anchor.x, minX, maxX);
  const y = constrain(anchor.y, minY, viewport.height - gap);
  const roomAbove = y - buttonHeight - gap * 2;
  const roomBelow = viewport.height - y - gap * 2;
  const above = roomAbove >= Math.min(size.height, roomBelow);
  const maxHeight = above ? roomAbove : roomBelow;
  const height = Math.min(size.height, maxHeight);
  const left = constrain(x - width, gap, viewport.width - width - gap);

  useEffect(() => {
    const update = () => setViewport(viewportSize());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    if (!active) return;
    return followRun(active, run => {
      setTurns(items => items.map(item => item.run.runId === active ? { ...item, run } : item));
      if (run.status !== "running") { setActive(undefined); setStopping(false); }
    }, setNotice);
  }, [active]);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open && stickToEnd && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [open, turns, stickToEnd]);

  function close() {
    onOpenChange(false);
    button.current?.focus();
  }

  async function submit(retry?: Turn) {
    const question = retry?.question ?? draft.trim();
    if (!question || active || locked.current) return;
    locked.current = true;
    setPending(true);
    setNotice("");
    const context = retry?.context ?? { companyId: company.id, year, region };
    const retryOf = retry?.run.runId;
    const sentAt = new Date();
    const fingerprint = JSON.stringify({ question, context, retryOf });
    try {
      session.current ??= (await pocRequest<{ sessionId: string }>("/api/sessions", "POST")).sessionId;
      const requestId = attempt.current?.fingerprint === fingerprint ? attempt.current.requestId : crypto.randomUUID();
      attempt.current = { fingerprint, requestId };
      const { runId } = await pocRequest<{ runId: string }>(`/api/sessions/${session.current}/runs`, "POST", { prompt: question, requestId, context });
      attempt.current = undefined;
      const run = { runId, status: "running", text: "", tools: [], sequence: 0 };
      setTurns(items => [...items.slice(-11), { question, scope: retry?.scope ?? scope, context, sentAt, retryOf, run }]);
      if (!retry) setDraft(value => value.trim() === question ? "" : value);
      setStickToEnd(true);
      setActive(runId);
    } catch (error) {
      const code = (error as Error).message;
      if (code === "SESSION_NOT_FOUND") {
        session.current = undefined;
        attempt.current = undefined;
      }
      setNotice(notices[code] ?? "发送失败，请稍后重试。");
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  async function stop() {
    if (!active || stopping) return;
    setStopping(true);
    try { await pocRequest(`/api/runs/${active}/cancel`, "POST"); }
    catch { setStopping(false); setNotice("停止请求失败，可以重试。"); }
  }

  function moveTo(nextX: number, nextY: number) {
    setPosition({ x: constrain(nextX, minX, maxX), y: constrain(nextY, minY, viewport.height - gap) });
  }

  function moveOrb(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    start.moved = dragged.current = true;
    moveTo(start.position.x + dx, start.position.y + dy);
  }

  return <>
    {open && <section id={id} className="fs-chat" role="dialog" aria-labelledby={`${id}-title`}
      style={{ left, top: above ? y - buttonHeight - gap - height : y + gap, width, height }}
      onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing) close(); }}>
      <header className="fs-chat-head">
        <div><h2 id={`${id}-title`}>FinScope Agent</h2><p>{scope}</p></div>
        <button type="button" className="fs-chat-resize" aria-label="调整对话框大小，方向键微调" title="拖动调整对话框大小"
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            resize.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, size: { width, height } };
          }}
          onPointerMove={event => {
            const start = resize.current;
            if (!start || start.pointer !== event.pointerId) return;
            start.moved = true;
            setSize({
              width: constrain(start.size.width + start.x - event.clientX, minWidth, maxWidth),
              height: constrain(start.size.height + start.y - event.clientY, 220, maxHeight),
            });
          }}
          onLostPointerCapture={() => { resize.current = undefined; }}
          onKeyDown={event => {
            const dx = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
            const dy = event.key === "ArrowUp" ? 24 : event.key === "ArrowDown" ? -24 : 0;
            if (!dx && !dy) return;
            event.preventDefault();
            setSize({ width: constrain(width + dx, minWidth, maxWidth), height: constrain(height + dy, 220, maxHeight) });
          }}>⤢</button>
        <button type="button" aria-label="关闭 Agent" onClick={close}>×</button>
      </header>
      <div ref={thread} className="fs-chat-thread" aria-label="对话消息" tabIndex={0} onScroll={event => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        setStickToEnd(scrollHeight - scrollTop - clientHeight < 40);
      }}>
        {!turns.length && <p className="fs-chat-muted">暂无消息。可以问当前企业的市场收入、依赖度或披露来源。</p>}
        {turns.map(turn => <article className="fs-chat-turn" key={turn.run.runId}>
          <div className="fs-chat-question">
            <p>{turn.question}</p>
            <small>
              {turn.retryOf && <span>重试</span>}
              <span>{turn.scope}</span>
              <time dateTime={turn.sentAt.toISOString()} title={fullMessageTime.format(turn.sentAt)}>{messageTime.format(turn.sentAt)}</time>
            </small>
          </div>
          <div className="fs-chat-answer" data-status={turn.run.status}>
            <div className="fs-chat-author"><img src={orbImage} width="27" height="27" alt="" /><strong>FinScope Agent</strong></div>
            <ChatReply run={turn.run} />
            {turn.run.status !== "running" && <ChatReplyActions runId={turn.run.runId} text={turn.run.text}
              busy={Boolean(active) || pending} retry={() => void submit(turn)} />}
          </div>
        </article>)}
      </div>
      <form className="fs-chat-compose" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <textarea ref={input} aria-label="给 Agent 发消息" placeholder="输入问题…" rows={2} maxLength={2000} value={draft}
          onChange={event => setDraft(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              void submit();
            }
          }} />
        <div><span role="status">{notice || "演示数据"}</span>
          {active ? <button type="button" className="fs-chat-control fs-chat-stop" aria-label="停止生成" title="停止生成"
            aria-busy={stopping} disabled={stopping} onClick={() => void stop()}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
          </button> : <button type="submit" className="fs-chat-control fs-chat-send" aria-label="发送消息" title="发送消息"
            aria-busy={pending} disabled={pending || !draft.trim()}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 19V5m-6 6 6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>}
        </div>
      </form>
    </section>}
    <button ref={button} type="button" className="fs-chat-orb" aria-label={open ? "收起 Agent" : "问 Agent"}
      aria-expanded={open} aria-controls={open ? id : undefined}
      style={{ right: viewport.width - x, bottom: viewport.height - y }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = false;
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, position: { x, y }, moved: false };
      }}
      onPointerMove={moveOrb} onLostPointerCapture={() => { drag.current = undefined; }}
      onClick={event => {
        if (event.detail !== 0 && dragged.current) return;
        if (open) close();
        else onOpenChange(true);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) close();
        const dx = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
        const dy = event.key === "ArrowUp" ? -16 : event.key === "ArrowDown" ? 16 : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        moveTo(x + dx, y + dy);
      }}>
      <span>问 Agent</span><img src={orbImage} width="38" height="38" alt="" draggable={false} />
    </button>
  </>;
}

function ChatReply({ run }: { run: View }) {
  return <div className="fs-chat-reply">
    {run.tools.length > 0 && <ul className="fs-chat-tools">
      {run.tools.map(tool => <li key={tool.toolCallId}>
        {kinds[tool.toolName] ?? "工具查询"} · {tool.status === "running" ? "查询中" : tool.status === "error" ? "查询失败" : tool.status === "no_data" ? "暂无记录" : "已完成"}
      </li>)}
    </ul>}
    {run.text && <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}
      components={{ img: ({ alt }) => alt, table: ({ children }) => <div className="fs-chat-table"><table>{children}</table></div> }}>{run.text}</ReactMarkdown>}
    {run.status === "running" && <p className="fs-chat-muted">{run.text ? "正在接收回复…" : "正在准备回复…"}</p>}
    {terminal[run.status] && <p className="fs-chat-muted">{notices[run.code ?? ""] ?? terminal[run.status]}</p>}
  </div>;
}
