import { useEffect, useRef, useState, type PointerEvent } from "react";
import { disclosureLabel, marketLabel, markerSize, type Market, type RegionId } from "./data";
import world from "./world.json";
import type { DemoSignal } from "./marketLayers";

export type MapProps = {
  markets: Market[];
  points: Market[];
  signals: DemoSignal[];
  boundaries: boolean;
  labels: boolean;
  selected?: RegionId;
  onSelect: (id: RegionId) => void;
};

export const countries = world.features;
export type Country = typeof countries[number];

export function marketStyle(market: Market) {
  if (market.record?.status === "disclosed") return market.record.amount > 0 ? "amount" : "zero";
  return market.record?.status ?? "absent";
}

const project = (lng: number, lat: number) => [(lng + 180) * 2.5, (90 - lat) * 2.5];
const countryPaths = countries.map(({ geometry, properties }) => {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates as number[][][]] : geometry.coordinates as number[][][][];
  return {
    id: properties.id,
    path: polygons.flatMap(polygon => polygon.map(ring =>
      ring.map(([lng, lat], index) => `${index ? "L" : "M"}${project(lng, lat).join(",")}`).join("") + "Z"
    )).join(""),
  };
});
const gridPath = [
  ...Array.from({ length: 11 }, (_, i) => `M${75 * (i + 1)},0V450`),
  ...Array.from({ length: 5 }, (_, i) => `M0,${75 * (i + 1)}H900`),
].join("");

export const placeLabels = [
  ["加拿大", -108, 57], ["格陵兰", -42, 72], ["英国", -3, 55], ["法国", 2, 46],
  ["西班牙", -4, 39], ["俄罗斯", 95, 62], ["土耳其", 35, 39], ["埃及", 29, 27],
  ["尼日利亚", 8, 10], ["肯尼亚", 38, 0], ["沙特阿拉伯", 45, 23],
  ["哈萨克斯坦", 67, 48], ["印度", 79, 22], ["中国", 103, 35],
  ["印度尼西亚", 118, -5], ["阿根廷", -64, -36], ["新西兰", 170, -43],
] as const;

const initial = { x: 0, y: 0, z: 1 };

function constrain(camera: typeof initial, rect: DOMRect) {
  const scale = Math.max(rect.width / 900, rect.height / 450);
  const left = 450 - rect.width / scale / 2;
  const top = 225 - rect.height / scale / 2;
  const { z } = camera;
  return {
    z,
    x: limit(camera.x, 900 - left - 900 * z, left),
    y: limit(camera.y, 450 - top - 450 * z, top),
  };
}
function limit(x: number, min: number, max: number) { return Math.min(max, Math.max(min, x)); }

export function FlatMap({ markets, points, signals, boundaries, labels, selected, onSelect }: MapProps) {
  const [camera, setCamera] = useState(initial);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; camera: typeof initial } | null>(null);
  const nextClickBlocked = useRef(false);

  useEffect(() => {
    const node = svg.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const scale = Math.max(rect.width / 900, rect.height / 450);
      const x = (event.clientX - rect.left - rect.width / 2) / scale + 450;
      const y = (event.clientY - rect.top - rect.height / 2) / scale + 225;
      setCamera(previous => {
        const z = limit(previous.z * Math.exp(-event.deltaY * 0.002), 1, 8);
        const ratio = z / previous.z;
        return constrain({ z, x: x - (x - previous.x) * ratio, y: y - (y - previous.y) * ratio }, rect);
      });
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, []);

  function start(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    nextClickBlocked.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, camera };
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.moved && Math.hypot(dx, dy) < 5) return;
    if (!state.moved) event.currentTarget.setPointerCapture(event.pointerId);
    state.moved = true;
    nextClickBlocked.current = true;
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = Math.max(rect.width / 900, rect.height / 450);
    setCamera(constrain({ ...state.camera, x: state.camera.x + dx / scale, y: state.camera.y + dy / scale }, rect));
  }

  function zoom(factor: number) {
    setCamera(previous => {
      const z = limit(previous.z * factor, 1, 8);
      const ratio = z / previous.z;
      return constrain({ z, x: 450 - (450 - previous.x) * ratio, y: 225 - (225 - previous.y) * ratio }, svg.current!.getBoundingClientRect());
    });
  }

  return <>
    <svg ref={svg} className={`fs-flat${boundaries ? "" : " without-boundaries"}`} viewBox="0 0 900 450" preserveAspectRatio="xMidYMid slice" aria-label="2D 市场地图"
      onPointerDown={start} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerLeave={() => { if (!drag.current?.moved) drag.current = null; }}
      onClickCapture={event => {
        if (nextClickBlocked.current && event.detail > 0) event.stopPropagation();
        nextClickBlocked.current = false;
      }}>
      <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.z})`}>
        <path className="fs-gridlines" d={gridPath} />
        {countryPaths.map(({ id, path }, index) => {
          const market = markets.find(item => item.id === id);
          return <path key={index} d={path} fillRule="evenodd"
            className={`fs-country${market ? " active" : ""}${id === selected ? " selected" : ""}`}
            onClick={market ? () => onSelect(market.id) : undefined} />;
        })}
        {labels && <g className="fs-geo-labels" aria-hidden="true">
          {placeLabels.map(([name, lng, lat]) => {
            const [x, y] = project(lng, lat);
            return <text key={name} x={x} y={y}>{name}</text>;
          })}
        </g>}
        {signals.map(signal => {
          const [x, y] = project(signal.lng, signal.lat);
          return <g key={signal.key} className={`fs-flat-signal ${signal.tone} ${signal.shape}`}
            transform={`translate(${x} ${y}) scale(${1 / camera.z})`} onClick={() => onSelect(signal.region)}>
            <title>样本信号 · {signal.region}</title>
            <circle className="fs-signal-hit" r="7" />
            {signal.shape === "diamond" ? <path d="M0 -4 4 0 0 4 -4 0Z" /> : <circle r={signal.shape === "ring" ? 3.5 : 2.4} />}
          </g>;
        })}
        {points.map(market => {
          const [x, y] = project(market.lng, market.lat);
          const r = markerSize(market);
          return <g key={market.id} transform={`translate(${x} ${y}) scale(${1 / camera.z})`}
            className={`fs-point ${marketStyle(market)}${selected === market.id ? " selected" : ""}`}
            role="button" tabIndex={0} aria-pressed={selected === market.id} aria-label={marketLabel(market)}
            onClick={() => onSelect(market.id)}
            onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(market.id); }
            }}>
            <title>{marketLabel(market)}{market.record?.status === "disclosed" && market.record.amount === 0 ? ` · ${disclosureLabel(market.record)}` : ""}</title>
            <circle r={Math.max(18, r + 5)} fill="transparent" />
            <circle className="fs-point-ring" r={r + 5} />
            <circle className="fs-point-dot" r={r} />
            {labels && <text x={r + 6} y="4">{market.name}</text>}
          </g>;
        })}
      </g>
    </svg>
    <MapControls zoom={zoom} reset={() => setCamera(initial)} />
  </>;
}

export function MapControls({ zoom, reset }: { zoom: (factor: number) => void; reset: () => void }) {
  return <div className="fs-map-tools">
    <button type="button" aria-label="放大地图" onClick={() => zoom(1.35)}>+</button>
    <button type="button" aria-label="缩小地图" onClick={() => zoom(1 / 1.35)}>−</button>
    <button type="button" aria-label="重置视角" onClick={reset}>⌂</button>
  </div>;
}
