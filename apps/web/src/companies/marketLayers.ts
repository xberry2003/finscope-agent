import type { Market, RegionId } from "./data";

export const marketLayers = [
  { id: "amounts", label: "市场收入", symbol: "●", description: "同口径金额按点位大小显示" },
  { id: "disclosures", label: "披露状态", symbol: "◇", description: "标记零值、缺失和不可比市场" },
  { id: "signals", label: "样本信号", symbol: "◆", description: "示意点位关联到所在市场" },
  { id: "boundaries", label: "国家边界", symbol: "▧", description: "显示国界及样本市场轮廓" },
  { id: "labels", label: "地图标签", symbol: "Aa", description: "显示地理名称和市场点位名称" },
] as const;
export type MarketLayer = typeof marketLayers[number]["id"];

const sampleSites: Record<RegionId, readonly [number, number][]> = {
  MX: [[32.5,-116.9],[31.7,-106.5],[25.7,-100.3],[21.9,-102.3],[20.7,-103.3],[19.2,-96.1],[20.9,-89.6],[15.8,-97.1]],
  US: [[47.6,-122.3],[37.8,-122.4],[34.1,-118.2],[40.8,-111.9],[39.7,-104.9],[32.8,-96.8],[29.8,-95.4],[41.9,-87.6],[42.3,-83],[33.7,-84.4],[25.8,-80.2],[38.9,-77],[40.7,-74],[42.4,-71]],
  BR: [[-3.7,-38.5],[-8.1,-34.9],[-12.9,-38.5],[-15.8,-47.9],[-19.9,-43.9],[-22.9,-43.2],[-23.6,-46.6],[-30,-51.2]],
  DE: [[53.6,10],[52.5,13.4],[51.2,6.8],[50.1,8.7],[48.8,9.2],[48.1,11.6]],
  ZA: [[-25.7,28.2],[-26.2,28],[-28.8,31.8],[-29.9,31],[-33.9,25.6],[-33.9,18.4]],
  JP: [[43.1,141.4],[38.3,140.9],[35.7,139.7],[35.2,137],[34.7,135.5],[34.4,132.5],[33.6,130.4]],
  AU: [[-12.5,130.8],[-19.3,146.8],[-27.5,153],[-33.9,151.2],[-37.8,145],[-31.9,115.9]],
};

export type DemoSignal = {
  key: string;
  kind: "signal";
  region: RegionId;
  lat: number;
  lng: number;
  tone: "amber" | "red" | "blue";
  shape: "ring" | "diamond" | "pin";
};

export function getDemoSignals(markets: Market[]) {
  return markets.flatMap(market => {
    if (!market.record) return [];
    const tone = market.record.status === "incomparable" ? "red" : market.record.status === "missing" ? "blue" : "amber";
    return sampleSites[market.id].map(([lat, lng], index): DemoSignal => ({
      key: `${market.id}-${index}`, kind: "signal", region: market.id, lat, lng, tone,
      shape: index % 3 === 0 ? "diamond" : index % 3 === 1 ? "ring" : "pin",
    }));
  });
}
