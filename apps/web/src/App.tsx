import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getSystemStatus, type PiPackage, type SystemStatus } from "./api/status";
import AgentPoc from "./pages/AgentPoc";
import CompaniesPage from "./companies/CompaniesPage";
import { readCompanyRoute } from "./companies/route";

const labels = { ok: "正常", error: "异常", unknown: "未确认", checking: "连接中" };
type State = keyof typeof labels;

function Status({ state }: { state: State }) {
  return <span className={`status ${state}`}><i aria-hidden="true" />{labels[state]}</span>;
}

function ServiceRow({ id, name, state, detail }: { id: string; name: string; state: State; detail: string }) {
  return <tr data-service={id}><th scope="row">{name}</th><td><Status state={state} /></td><td>{detail}</td></tr>;
}

const financeErrors: Record<string, string> = {
  UPSTREAM_TIMEOUT: "FastAPI 健康检查超时",
  UPSTREAM_UNAVAILABLE: "无法连接 FastAPI",
  INVALID_RESPONSE: "FastAPI 健康响应无效",
  SQLITE_UNAVAILABLE: "SQLite 连接或查询失败",
};
const timeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });

function describePi(pkg?: PiPackage) {
  return pkg ? `${pkg.version ?? "版本未知"} · ${pkg.loaded ? "已加载" : "加载失败"}` : "待确认";
}

type Theme = "light" | "dark";
const themeKey = "finscope.theme";

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Storage may be unavailable. */ }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function App() {
  const [hash, setHash] = useState(location.hash);
  const [theme, setTheme] = useState(initialTheme);
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try { localStorage.setItem(themeKey, next); } catch { /* The current tab still applies the choice. */ }
  }
  const showPoc = hash === "#poc";
  const diagnostic = showPoc || hash === "#status";
  const home = !diagnostic && readCompanyRoute(hash).kind === "search";
  const path = hash.split("?")[0];
  const monitor = path.startsWith("#/companies/") && path !== "#/companies/";
  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const nextTheme = theme === "light" ? "切换到深色模式" : "切换到浅色模式";
  const themeControl = <button type="button" className={`theme-toggle${home ? " theme-toggle-home" : ""}`}
    aria-label={nextTheme} title={nextTheme} onClick={toggleTheme}>
    <span aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
  </button>;

  return <>
    {home && themeControl}
    {!home && <header className={`topbar${diagnostic ? "" : " fs-topbar"}${monitor ? " fs-monitor-topbar" : ""}`}>
      <div className="topbar-inner">
        <a className="identity fs-brand" href="#/companies"><span className="mark" aria-hidden="true">F</span><strong>FinScope</strong></a>
        <nav className="topnav" aria-label="页面">
          <a href="#/companies" aria-current={!diagnostic ? "page" : undefined}>企业工作台</a>
          <a href="#status" aria-current={hash === "#status" ? "page" : undefined}>服务状态</a>
          <a href="#poc" aria-current={showPoc ? "page" : undefined}>Agent PoC</a>
          {themeControl}
        </nav>
      </div>
    </header>}
    {diagnostic ? <Diagnostics showPoc={showPoc} /> : <CompaniesPage hash={hash} />}
  </>;
}

function Diagnostics({ showPoc }: { showPoc: boolean }) {
  const [status, setStatus] = useState<SystemStatus>();
  const [checking, setChecking] = useState(true);
  const [checkedAt, setCheckedAt] = useState<Date>();
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setChecking(true);
    try {
      const result = await getSystemStatus(controller.signal);
      if (!controller.signal.aborted) setStatus(result);
    } catch {
      if (!controller.signal.aborted) setStatus(undefined);
    } finally {
      if (!controller.signal.aborted) {
        setCheckedAt(new Date());
        setChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, [refresh, showPoc]);

  const probe = (state: State): State => checking ? "checking" : state;
  const pi = status?.pi;
  const finance = status?.financial;

  return (
    <>
      <main hidden={showPoc}>
        <p className="subtitle">全球市场敞口与金融风险分析智能体</p>
        <section className="panel" aria-label="服务状态">
          <div className="toolbar">
            <h1>服务状态</h1>
            <div className="actions">
              <span className="last-check" role="status">{checking ? "正在检查服务" : "检查完成"}{checkedAt && <> · 最近检查 <time dateTime={checkedAt.toISOString()}>{timeFormat.format(checkedAt)}</time></>}</span>
              <button type="button" disabled={checking} onClick={() => void refresh()}>重新检查</button>
            </div>
          </div>
          <table>
            <thead><tr><th scope="col">组件</th><th scope="col">状态</th><th scope="col">检查结果</th></tr></thead>
            <tbody>
              <ServiceRow id="web" name="React Frontend" state="ok" detail="当前页面已渲染" />
              <ServiceRow id="agent" name="Pi Agent Server" state={probe(status ? "ok" : "error")} detail={checking ? "正在请求状态接口" : status ? `Node HTTP 已响应 · ${status.environment}` : "无法读取 Node 状态接口"} />
              <ServiceRow id="pi" name="Pi 依赖" state={probe(pi ? pi.ready ? "ok" : "error" : "unknown")} detail={`core ${describePi(pi?.core)} / ai ${describePi(pi?.ai)}`} />
              <ServiceRow id="finance" name="FastAPI Financial Data Service" state={probe(finance?.fastapi ?? "unknown")} detail={finance?.fastapi === "ok" ? "FastAPI 已响应" : finance?.code ? financeErrors[finance.code] ?? "FastAPI 状态异常" : "等待健康响应"} />
              <ServiceRow id="sqlite" name="SQLite 数据库" state={probe(finance?.sqlite ?? "unknown")} detail={finance?.sqlite === "ok" ? "SELECT 1 成功" : finance?.sqlite === "error" ? "数据库连接或查询失败" : "等待 FastAPI 检查结果"} />
            </tbody>
          </table>
        </section>
        <p className="note">STEP 01 · 工程健康检查</p>
      </main>
      <main hidden={!showPoc}><AgentPoc agent={labels[probe(status ? "ok" : "error")]} finance={labels[probe(finance?.fastapi ?? "unknown")]} /></main>
    </>
  );
}
