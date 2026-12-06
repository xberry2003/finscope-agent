import { disclosureLabel, measure, money, percent, type Market, type RegionId } from "./data";

type MarketPanelProps = {
  markets: Market[];
  year: number;
  region?: RegionId;
  onSelect: (region: RegionId) => void;
};

function amountOf(market: Market) {
  return market.record?.status === "disclosed" ? market.record.amount : undefined;
}

export function DisclosureFeed({ markets, year, region, onSelect }: MarketPanelProps) {
  const ordered = [...markets].sort((left, right) => {
    return Number(amountOf(left) !== undefined) - Number(amountOf(right) !== undefined);
  });
  return <section className="fs-panel fs-monitor-feed" aria-label="披露动态">
    <div className="fs-panel-head"><h2>披露动态</h2><span className="fs-monitor-count">{year} 财年</span></div>
    <ul className="fs-monitor-scroll">
      {ordered.map(market => {
        const amount = amountOf(market);
        return <li key={market.id}>
          <button type="button" aria-pressed={region === market.id} onClick={() => onSelect(market.id)}>
            <span className="fs-feed-meta">
              <span className="fs-feed-market">{market.id}</span>
              <span>样本年报</span>
              <span className={`fs-feed-tag ${market.record?.status ?? "absent"}`}>{disclosureLabel(market.record)}</span>
            </span>
            <strong>{amount === undefined
              ? `${market.name}市场 · ${disclosureLabel(market.record)}`
              : `${market.name}市场营业收入 ${money.format(amount)} ${measure}`}</strong>
            <span className="fs-feed-foot">
              <span>{market.record && "page" in market.record ? `第 ${market.record.page} 页` : "演示记录"}</span>
              <span>{year} 财年</span>
            </span>
          </button>
        </li>;
      })}
    </ul>
  </section>;
}

export function MonitorInsights({ markets, year, region, total, onSelect, onAsk }: MarketPanelProps & {
  total: number;
  onAsk: () => void;
}) {
  const current = markets.find(market => market.id === region);
  const ranked = markets
    .flatMap(market => {
      const amount = amountOf(market);
      return amount !== undefined && total > 0 ? [{ market, amount, share: amount / total }] : [];
    })
    .sort((left, right) => right.amount - left.amount);
  const top = ranked[0];
  const gaps = markets.filter(market => market.record?.status === "missing" || market.record?.status === "incomparable");
  const currentAmount = current && amountOf(current);

  return <div className="fs-monitor-secondary">
    <section className="fs-panel fs-monitor-insight" aria-label="市场洞察">
      <div className="fs-panel-head"><h2>市场洞察</h2><span className="fs-monitor-count">样本摘要</span></div>
      <div className="fs-insight-text">
        <strong>{current ? current.name : "企业市场总览"}</strong>
        <p>{current
          ? currentAmount === undefined ? `${year} 财年${disclosureLabel(current.record)}。` : `${year} 财年披露营业收入 ${money.format(currentAmount)} ${measure}。`
          : top ? `${year} 财年共有 ${ranked.length} 个市场具备同口径披露。${top.market.name}为其中收入最高的市场，占集团营业收入 ${percent.format(top.share)}。` : `${year} 财年暂无同口径收入数据。`}</p>
        {!current && gaps.length > 0 && <p>{gaps.map(market => `${market.name}${disclosureLabel(market.record)}`).join("，")}。</p>}
      </div>
      <button type="button" className="fs-insight-agent" onClick={onAsk}>打开 Agent 面板</button>
    </section>
    <section className="fs-panel fs-monitor-exposure" aria-label="市场依赖度">
      <div className="fs-panel-head"><h2>市场依赖度</h2><span className="fs-monitor-count">占集团收入</span></div>
      <ul className="fs-monitor-scroll">
        {ranked.map(({ market, share, amount }) => <li key={market.id}>
          <button type="button" className={share === 0 ? "fs-exposure-zero" : undefined}
            aria-pressed={market.id === region} onClick={() => onSelect(market.id)}>
            <span className="fs-exposure-head"><span><i aria-hidden="true" />{market.name}</span><strong>{percent.format(share)}</strong></span>
            <span className="fs-exposure-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, share * 100)}%` }} /></span>
            <span className="fs-exposure-foot">{money.format(amount)} {measure}</span>
          </button>
        </li>)}
      </ul>
      {!ranked.length && <p className="fs-insight-text">当年无同口径数据</p>}
    </section>
  </div>;
}
