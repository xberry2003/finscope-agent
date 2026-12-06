import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { basis, disclosureLabel, getYearView, measure, money, percent, regions, type Company, type Market, type RegionId } from "./data";
import { marketStyle } from "./FlatMap";
import MapViewport from "./MapViewport";
import { companiesHash, companyHash, type CompanyLocation, type MapView } from "./route";
import { getDemoSignals, marketLayers, type MarketLayer } from "./marketLayers";
import { DisclosureFeed, MonitorInsights } from "./MonitorPanels";
import "./monitor.css";

class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? <div className="fs-map-message fallback" role="status">地图无法渲染，可使用地区列表查看数据</div>
      : this.props.children;
  }
}

function Timeline({ years, year, onPreview, onCommit }: {
  years: Company["years"];
  year: number;
  onPreview: (year?: number) => void;
  onCommit: (year: number) => void;
}) {
  const pointer = useRef<number | null>(null);
  const index = years.findIndex(item => item.year === year);
  const finish = (input: HTMLInputElement) => {
    pointer.current = null;
    onCommit(years[input.valueAsNumber].year);
  };

  return <div className="fs-timeline">
    <div className="fs-timeline-title"><label htmlFor="fs-year">报告财年</label><output htmlFor="fs-year">{year}</output></div>
    <div className="fs-timeline-track">
      <input id="fs-year" type="range" min={0} max={years.length - 1} step={1} value={index}
        aria-valuetext={`${year} 财年`}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onChange={event => {
          const next = years[event.currentTarget.valueAsNumber].year;
          if (pointer.current === null) onCommit(next);
          else onPreview(next);
        }}
        onPointerUp={event => { if (pointer.current === event.pointerId) finish(event.currentTarget); }}
        onLostPointerCapture={() => { if (pointer.current !== null) { pointer.current = null; onPreview(); } }}
        onPointerCancel={() => { pointer.current = null; onPreview(); }} />
      <div className="fs-ticks">
        {years.map(item => <button type="button" key={item.year} aria-pressed={year === item.year} onClick={() => onCommit(item.year)}>{item.year}</button>)}
      </div>
    </div>
  </div>;
}

function MarketList({ markets, onSelect, selected }: { markets: Market[]; onSelect: (id: RegionId) => void; selected?: RegionId }) {
  return <ul className="fs-markets">
    {markets.map(market => {
      const value = market.record?.status === "disclosed" ? market.record.amount : undefined;
      return <li key={market.id}>
        <button type="button" onClick={() => onSelect(market.id)} aria-pressed={market.id === selected}>
          <i className={`fs-key ${marketStyle(market)}`} aria-hidden="true" />
          <span>{market.name}<small>{market.id}</small></span>
          <strong>{value === undefined ? disclosureLabel(market.record) : money.format(value)}</strong>
        </button>
      </li>;
    })}
  </ul>;
}

function MarketTrend({ company, region, year }: { company: Company; region: RegionId; year: number }) {
  const records = company.years.map(fiscal => ({ year: fiscal.year, record: fiscal.records[region] }));
  const max = Math.max(1, ...records.map(({ record }) => record?.status === "disclosed" ? record.amount : 0));
  return <div className="fs-trend">
    <div className="fs-section-label"><h3>地区收入趋势</h3><small>{measure}</small></div>
    <ul>{records.map(item => {
      const value = item.record?.status === "disclosed" ? item.record.amount : undefined;
      return <li key={item.year} className={item.year === year ? "current" : ""}>
        <span>{item.year}</span>
        <span className="fs-bar" aria-hidden="true">{value !== undefined && value > 0 && <i style={{ width: `${value / max * 100}%` }} />}</span>
        <strong>{value === undefined ? disclosureLabel(item.record) : money.format(value)}</strong>
      </li>;
    })}</ul>
  </div>;
}

function DataPanel({ company, year, region, data, onSelect }: {
  company: Company;
  year: number;
  region?: RegionId;
  data: ReturnType<typeof getYearView>;
  onSelect: (id?: RegionId) => void;
}) {
  const market = regions.find(item => item.id === region);
  const record = data.markets.find(item => item.id === region)?.record;
  const amount = record?.status === "disclosed" ? record.amount : undefined;
  return <aside className="fs-panel fs-data" aria-label="财务数据">
    <div className="fs-panel-head">
      <h2>{market ? "地区详情" : "企业总览"}</h2>
      {market ? <button type="button" className="fs-quiet" onClick={() => onSelect()}>← 返回总览</button> : <span className="fs-year-tag">{year} 财年</span>}
    </div>
    {market ? <>
      <div className="fs-detail">
        <div className="fs-detail-line"><h3>{market.name} <small>{market.id}</small></h3><span className="fs-year-tag">{year} 财年</span></div>
        <dl className="fs-kpis">
          <div><dt>地区营业收入</dt><dd>{amount === undefined ? "—" : money.format(amount)}<small>{measure}</small></dd></div>
          <div><dt>市场依赖度</dt><dd>{amount === undefined || data.fiscal.total <= 0 ? "—" : percent.format(amount / data.fiscal.total)}</dd></div>
        </dl>
        <dl className="fs-facts">
          <div><dt>披露状态</dt><dd>{disclosureLabel(record)}</dd></div>
          <div><dt>收入统计口径</dt><dd>{basis}</dd></div>
          <div><dt>依赖度口径</dt><dd>地区营业收入 ÷ 集团营业收入</dd></div>
          {record && "page" in record && <div><dt>样本来源</dt><dd>虚构年报 {year} · 第 {record.page} 页</dd></div>}
        </dl>
      </div>
      <MarketTrend company={company} region={market.id} year={year} />
      <div className="fs-section-label"><h3>切换地区</h3><small>{measure}</small></div>
    </> : <>
      <div className="fs-detail">
        <dl className="fs-kpis">
          <div><dt>有记录的地区</dt><dd>{data.covered}<small>个 · {data.comparableCount} 个可比</small></dd></div>
          <div><dt>样本地区收入合计</dt><dd>{data.comparableCount ? money.format(data.subtotal) : "—"}<small>{measure}</small></dd></div>
        </dl>
        <dl className="fs-facts">
          <div><dt>集团营业收入</dt><dd>{money.format(data.fiscal.total)} {measure}</dd></div>
          <div><dt>收入统计口径</dt><dd>{basis}</dd></div>
          <div><dt>集团收入来源</dt><dd>虚构年报 {year} · 第 {data.fiscal.totalPage} 页</dd></div>
        </dl>
      </div>
      <div className="fs-section-label"><h3>地区收入分布</h3><small>{measure}</small></div>
    </>}
    <MarketList markets={data.markets} onSelect={onSelect} selected={market?.id} />
  </aside>;
}

function AgentDrawer({ company, year, region, onClose }: {
  company: Company; year: number; region?: RegionId; onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const [overlay, setOverlay] = useState(() => window.matchMedia("(max-width: 980px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 980px)");
    const sync = () => setOverlay(media.matches);
    media.addEventListener("change", sync);
    sync();
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    close.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && window.matchMedia("(max-width: 980px)").matches) {
        event.preventDefault();
        close.current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);

  return <>
    <div className="fs-drawer-scrim" aria-hidden="true" onClick={onClose} />
    <aside id="fs-agent-drawer" className="fs-panel fs-agent" role={overlay ? "dialog" : undefined} aria-modal={overlay || undefined} aria-labelledby="fs-agent-title">
      <div className="fs-panel-head">
        <h2 id="fs-agent-title">问 Agent</h2>
        <button ref={close} type="button" className="fs-quiet" aria-label="关闭 Agent" onClick={onClose}>×</button>
      </div>
      <p className="fs-agent-context">{company.name} · {regions.find(item => item.id === region)?.name ?? "企业总览"} · {year} 财年</p>
      <p className="fs-agent-message">对话功能待接入</p>
      <div className="fs-agent-compose">
        <input type="text" disabled aria-label="Agent 输入暂不可用" placeholder="输入暂不可用" />
        <button type="button" disabled>发送</button>
      </div>
    </aside>
  </>;
}

const utcTime = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "UTC", hour12: false,
});

function MonitorClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <time dateTime={now.toISOString()}>{utcTime.format(now)} UTC</time>;
}

function LayerControl({ enabled, onChange }: {
  enabled: ReadonlySet<MarketLayer>;
  onChange: (id: MarketLayer) => void;
}) {
  const [open, setOpen] = useState(() => !window.matchMedia("(max-width: 1100px)").matches);
  const [query, setQuery] = useState("");
  const visible = marketLayers.filter(layer => layer.label.includes(query.trim()));
  return <div className="fs-monitor-layers">
    <button type="button" className="fs-layers-toggle" aria-expanded={open} aria-controls="fs-layer-options"
      onClick={() => setOpen(!open)}>图层 <span aria-hidden="true">{open ? "▾" : "▸"}</span></button>
    <div id="fs-layer-options" hidden={!open}>
      <input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}
        aria-label="搜索图层" placeholder="搜索图层…" />
      {visible.map(layer => <label key={layer.id} title={layer.description}>
        <input type="checkbox" checked={enabled.has(layer.id)} onChange={() => onChange(layer.id)} />
        <span aria-hidden="true" className={`fs-layer-symbol ${layer.id}`}>{layer.symbol}</span>
        <span>{layer.label}</span>
      </label>)}
      {!visible.length && <span className="fs-layer-empty">无匹配图层</span>}
    </div>
  </div>;
}

export default function Workbench({ company, state }: { company: Company; state: CompanyLocation }) {
  const [preview, setPreview] = useState<{ hash: string; year: number }>();
  const [failed, setFailed] = useState(false);
  const [visibleView, setVisibleView] = useState<MapView>();
  const [drawer, setDrawer] = useState(false);
  const [focused, setFocused] = useState(false);
  const [layers, setLayers] = useState<ReadonlySet<MarketLayer>>(() => new Set(marketLayers.map(layer => layer.id)));
  const agentButton = useRef<HTMLButtonElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const [share, setShare] = useState<{ hash: string; copied: boolean }>();
  const hash = companyHash(state);
  const year = preview?.hash === hash ? preview.year : state.year;
  const data = useMemo(() => getYearView(company, year), [company, year]);
  const points = useMemo(() => data.markets.filter(market => {
    return layers.has(marketStyle(market) === "amount" ? "amounts" : "disclosures");
  }), [data.markets, layers]);
  const signals = useMemo(() => layers.has("signals") ? getDemoSignals(data.markets) : [], [data.markets, layers]);
  const { companyId, year: committedYear, view } = state;
  const setRegion = useCallback((region?: RegionId) => {
    location.hash = companyHash({ companyId, year: committedYear, view, region });
  }, [companyId, committedYear, view]);
  const globeFailure = useCallback(() => setFailed(true), []);
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    requestAnimationFrame(() => agentButton.current?.focus());
  }, []);

  useEffect(() => { setPreview(undefined); }, [hash]);
  useEffect(() => { if (share?.hash === hash && !share.copied) shareInput.current?.select(); }, [share, hash]);

  async function copyLink() {
    const url = new URL(location.href);
    url.hash = hash;
    try {
      await navigator.clipboard.writeText(url.href);
      setShare({ hash, copied: true });
    } catch {
      setShare({ hash, copied: false });
    }
  }

  function selectYear(next: number) {
    setPreview(next === state.year ? undefined : { hash, year: next });
    location.hash = companyHash({ ...state, year: next });
  }

  function toggleLayer(id: MarketLayer) {
    setLayers(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const globe = state.view === "3d" && !failed;
  const visibleGlobe = (visibleView ?? (globe ? "3d" : "2d")) === "3d";
  const mapProps = {
    markets: data.markets, points, signals, selected: state.region, onSelect: setRegion,
    boundaries: layers.has("boundaries"), labels: layers.has("labels"),
  };

  return <main className="fs-workbench fs-monitor">
    {share?.hash === hash && !share.copied && <div className="fs-share"><label htmlFor="fs-share">手动复制链接</label><input id="fs-share" ref={shareInput} readOnly value={location.href} /></div>}
    <div className={`fs-layout fs-monitor-layout${focused ? " map-focused" : ""}`}>
      <section className="fs-panel fs-map" aria-label="市场地图">
        <div className="fs-panel-head fs-monitor-toolbar">
          <div className="fs-monitor-location">
            <h1>{company.name}</h1><span>{company.ticker}</span>
          </div>
          <MonitorClock />
          <div className="fs-monitor-actions">
            <div className="fs-segments" role="group" aria-label="地图视图">
              <button type="button" aria-pressed={state.view === "2d"} onClick={() => { location.hash = companyHash({ ...state, view: "2d" }); }}>2D</button>
              <button type="button" aria-pressed={state.view === "3d"} onClick={() => {
                setFailed(false);
                location.hash = companyHash({ ...state, view: "3d" });
              }}>3D</button>
            </div>
            <button type="button" className="fs-quiet fs-focus-map" aria-pressed={focused} onClick={() => setFocused(!focused)}>
              {focused ? "恢复面板" : "聚焦地图"}
            </button>
            <button type="button" className="fs-quiet" onClick={() => void copyLink()}>{share?.hash === hash && share.copied ? "已复制" : "复制链接"}</button>
          </div>
        </div>
        <div className={`fs-canvas ${visibleGlobe ? "fs-canvas-globe" : "fs-canvas-flat"}`}>
          <MapBoundary>
            <MapViewport {...mapProps} view={globe ? "3d" : "2d"} onVisible={setVisibleView} onGlobeFailure={globeFailure} />
            {state.view === "3d" && failed && <div className="fs-map-message fallback" role="status">3D 地球不可用，已显示 2D 地图</div>}
          </MapBoundary>
          <LayerControl enabled={layers} onChange={toggleLayer} />
          <Timeline years={company.years} year={year} onCommit={selectYear}
            onPreview={next => setPreview(next === undefined ? undefined : { hash, year: next })} />
          <div className="fs-legend" aria-label="地图图例">
            <span><i className="fs-key amount" />点位大小表示可比收入</span>
            <span><i className="fs-key zero" />披露为零</span>
            <span><i className="fs-key missing" />未披露</span>
            <span><i className="fs-key incomparable" />不可比</span>
            <span><i className="fs-key absent" />当年无记录</span>
          </div>
          <small className="fs-attribution">Natural Earth{visibleGlobe && " · NASA GSFC"}</small>
        </div>
      </section>
      <div className="fs-monitor-primary" hidden={focused}>
        <DataPanel company={company} year={year} region={state.region} data={data} onSelect={setRegion} />
        <DisclosureFeed markets={data.markets} year={year} region={state.region} onSelect={setRegion} />
      </div>
      {!focused && <MonitorInsights markets={data.markets} year={year} region={state.region} total={data.fiscal.total}
        onSelect={setRegion} onAsk={() => setDrawer(true)} />}
    </div>
    {drawer && <AgentDrawer company={company} year={year} region={state.region} onClose={closeDrawer} />}
    <footer className="fs-monitor-footer"><span className="fs-demo">演示数据</span><span>{company.name} · {year} 财年</span>
      <a href={companiesHash}>切换企业</a>
    </footer>
    <button ref={agentButton} type="button" className="fs-agent-trigger" aria-expanded={drawer}
      aria-controls={drawer ? "fs-agent-drawer" : undefined} onClick={() => setDrawer(true)}>
      <span aria-hidden="true">✦</span> 问 Agent
    </button>
  </main>;
}
