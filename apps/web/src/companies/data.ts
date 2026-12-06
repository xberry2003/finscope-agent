export const regions = [
  { id: "MX", name: "墨西哥", lat: 23.6, lng: -102.5 },
  { id: "US", name: "美国", lat: 38, lng: -97 },
  { id: "BR", name: "巴西", lat: -13, lng: -52 },
  { id: "DE", name: "德国", lat: 51.2, lng: 10.4 },
  { id: "ZA", name: "南非", lat: -29, lng: 25 },
  { id: "JP", name: "日本", lat: 36.4, lng: 138 },
  { id: "AU", name: "澳大利亚", lat: -25.3, lng: 133.8 },
] as const;

export type Region = typeof regions[number];
export type RegionId = Region["id"];

type Disclosure = { status: "disclosed"; amount: number; page: number }
  | { status: "missing" }
  | { status: "incomparable"; page: number };

type FiscalYear = {
  year: number;
  total: number;
  totalPage: number;
  records: Partial<Record<RegionId, Disclosure>>;
};

export type Company = {
  id: string;
  name: string;
  ticker: string;
  years: readonly FiscalYear[];
};

const disclosed = (amount: number, page: number): Disclosure => ({ status: "disclosed", amount, page });

const companies: readonly Company[] = [
  {
    id: "chenghai", name: "澄海精工", ticker: "DEMO01",
    years: [
      { year: 2022, total: 1450, totalPage: 32, records: { US: disclosed(305, 34), DE: disclosed(104, 34), JP: disclosed(86, 35), AU: disclosed(0, 35) } },
      { year: 2023, total: 1720, totalPage: 34, records: { MX: disclosed(162, 36), US: disclosed(332, 36), BR: { status: "missing" }, DE: disclosed(124, 36), JP: disclosed(98, 37) } },
      { year: 2024, total: 2000, totalPage: 36, records: { MX: disclosed(248, 38), US: disclosed(384, 38), BR: { status: "incomparable", page: 39 }, DE: disclosed(156, 38), ZA: { status: "missing" }, JP: disclosed(112, 39), AU: disclosed(0, 39) } },
    ],
  },
  {
    id: "chenghai-drive", name: "澄海传动", ticker: "DEMO02",
    years: [
      { year: 2021, total: 520, totalPage: 20, records: { MX: disclosed(24, 22), BR: { status: "missing" }, DE: disclosed(74, 22) } },
      { year: 2023, total: 710, totalPage: 22, records: { MX: disclosed(65, 24), BR: disclosed(50, 25), DE: { status: "incomparable", page: 25 }, ZA: disclosed(0, 25) } },
      { year: 2024, total: 850, totalPage: 24, records: { MX: disclosed(110, 26), BR: disclosed(64, 26), DE: disclosed(158, 26), ZA: disclosed(42, 27) } },
    ],
  },
];

// Replace this local source with the approved ordinary business API once its DTO is accepted.
export const companyDirectory = {
  search(query: string) {
    const term = query.trim().toUpperCase();
    return term ? companies.filter(company => company.name.includes(term) || company.ticker.includes(term)) : companies;
  },
  get(id: string) {
    return companies.find(company => company.id === id);
  },
};

export const money = new Intl.NumberFormat("zh-CN");
export const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
export const measure = "人民币百万元";
export const basis = "合并口径 · 按客户所在地";
export type Market = Region & { record?: Disclosure };

export function getYearView(company: Company, year: number) {
  const fiscal = company.years.find(item => item.year === year)!;
  const markets: Market[] = regions
    .filter(region => region.id in fiscal.records || company.years.some(item => region.id in item.records))
    .map(region => ({ ...region, record: fiscal.records[region.id] }));
  const comparable = markets.flatMap(market => market.record?.status === "disclosed" ? [market.record.amount] : []);
  return {
    fiscal, markets,
    covered: markets.filter(item => item.record).length,
    comparableCount: comparable.length,
    subtotal: comparable.reduce((sum, amount) => sum + amount, 0),
  };
}

export function disclosureLabel(record?: Disclosure) {
  if (!record) return "当年无记录";
  if (record.status === "disclosed") return record.amount === 0 ? "披露为零" : "已披露";
  return record.status === "missing" ? "未披露" : "不可比";
}

export function marketLabel(market: Market) {
  const record = market.record;
  return record?.status === "disclosed"
    ? `${market.name} · ${money.format(record.amount)} ${measure}`
    : `${market.name} · ${disclosureLabel(record)}`;
}

export function markerSize(market: Market) {
  const record = market.record;
  return record?.status === "disclosed" && record.amount > 0 ? 5 + Math.sqrt(record.amount) * 0.48 : 6;
}
