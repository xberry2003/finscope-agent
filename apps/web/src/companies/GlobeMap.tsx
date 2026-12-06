import { useEffect, useRef, useState } from "react";
import type { GlobeInstance } from "globe.gl";
import { marketLabel, markerSize, type Market } from "./data";
import { countries, MapControls, marketStyle, type Country, type MapProps } from "./FlatMap";

import textureUrl from "./black-marble-2016.webp";
import type { DemoSignal } from "./marketLayers";

const transparent = "rgba(0,0,0,0)";
const defaultView = { lat: 27, lng: -37, altitude: 1.9 };
const countryId = (country: object) => (country as Country).properties.id;

function renderMarkets(globe: GlobeInstance, props: MapProps, node: HTMLElement) {
  const active = new Set(props.markets.map(market => market.id as string));
  const theme = getComputedStyle(node);
  const land = theme.getPropertyValue("--map-land").trim();
  const market = theme.getPropertyValue("--map-market").trim();
  const selection = theme.getPropertyValue("--map-selection").trim();
  globe.polygonCapColor(country => {
    const id = countryId(country);
    return id === props.selected ? selection : props.boundaries && active.has(id) ? market : land;
  });
  const border = theme.getPropertyValue("--globe-border").trim();
  globe.polygonStrokeColor(() => props.boundaries ? border : transparent);
  globe.htmlElementsData([...props.signals, ...props.points.map(market => ({ ...market }))]);
}

export default function GlobeMap({ onFailure, onReady, startCenter, ...props }: MapProps & {
  onFailure: () => void;
  onReady: () => void;
  startCenter?: { lat: number; lng: number };
}) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<GlobeInstance | null>(null);
  const latest = useRef(props);
  const startingView = useRef(startCenter);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const previous = latest.current.selected;
    latest.current = props;
    const globe = instance.current;
    if (!globe) return;
    renderMarkets(globe, props, host.current!);
    if (previous !== props.selected) {
      const selected = props.markets.find(market => market.id === props.selected);
      if (selected) globe.pointOfView({ lat: selected.lat, lng: selected.lng }, 320);
    }
  }, [props.markets, props.points, props.signals, props.boundaries, props.labels, props.selected, props.onSelect]);

  useEffect(() => {
    const node = host.current!;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let paint: number | undefined;
    const deadline = window.setTimeout(onFailure, 15000);
    const lost = (event: Event) => {
      event.preventDefault();
      onFailure();
    };

    async function mount() {
      const { default: Globe } = await import("globe.gl");
      if (disposed) return;
      const globe = new Globe(node, { animateIn: false, waitForGlobeReady: true });
      instance.current = globe;
      const renderer = globe.renderer();
      const renderedCanvas: HTMLCanvasElement = renderer.domElement;
      renderedCanvas.addEventListener("webglcontextlost", lost);
      canvas = renderedCanvas;
      const theme = getComputedStyle(node);
      const material = globe.globeMaterial() as {
        color?: { set: (value: string) => void };
        map?: { anisotropy: number; needsUpdate: boolean };
      };
      material.color?.set(theme.getPropertyValue("--globe-water").trim());
      globe.onGlobeReady(() => {
        if (disposed) return;
        window.clearTimeout(deadline);
        if (material.map) {
          material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
          material.map.needsUpdate = true;
        }
        const selected = latest.current.markets.find(market => market.id === latest.current.selected);
        const anchor = selected ?? startingView.current ?? defaultView;
        const target = { ...defaultView, lat: anchor.lat, lng: anchor.lng };
        const roll = Boolean(startingView.current) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        globe.pointOfView(roll ? { ...target, lat: Math.max(-80, target.lat - 7), lng: target.lng - 13, altitude: 2.18 } : target, 0);
        paint = requestAnimationFrame(() => {
          if (disposed) return;
          if (roll) globe.pointOfView(target, 450);
          setReady(true);
          onReady();
        });
      }).globeImageUrl(textureUrl).backgroundColor(theme.getPropertyValue("--globe-space").trim())
        .globeCurvatureResolution(1.5)
        .showAtmosphere(true).atmosphereColor(theme.getPropertyValue("--globe-sky").trim()).atmosphereAltitude(0.17)
        .showGraticules(false).polygonsData(countries)
        .polygonAltitude(0.0015).polygonCapCurvatureResolution(3)
        .polygonSideColor(() => transparent)
        .polygonsTransitionDuration(0)
        .showPointerCursor((kind, value) => kind === "polygon" && latest.current.markets.some(market => market.id === countryId(value)))
        .onPolygonClick(value => {
          const market = latest.current.markets.find(item => item.id === countryId(value));
          if (market) latest.current.onSelect(market.id);
        })
        .htmlLat("lat").htmlLng("lng").htmlAltitude(0.014).htmlTransitionDuration(0)
        .htmlElement(value => {
          if ("kind" in value && value.kind === "signal") {
            const signal = value as DemoSignal;
            const marker = document.createElement("span");
            marker.className = `fs-globe-signal ${signal.tone} ${signal.shape}`;
            marker.setAttribute("aria-hidden", "true");
            marker.title = `样本信号 · ${signal.region}`;
            marker.addEventListener("pointerdown", event => event.stopPropagation());
            marker.addEventListener("click", event => {
              event.stopPropagation();
              latest.current.onSelect(signal.region);
            });
            return marker;
          }
          const market = value as Market;
          const selected = latest.current.selected === market.id;
          const button = document.createElement("button");
          button.type = "button";
          button.className = `fs-globe-point ${marketStyle(market)}${selected ? " selected" : ""}`;
          button.setAttribute("aria-label", marketLabel(market));
          button.setAttribute("aria-pressed", String(selected));
          button.title = marketLabel(market);
          button.style.setProperty("--diameter", `${markerSize(market) * 1.65}px`);
          const name = document.createElement("span");
          name.textContent = market.name;
          if (latest.current.labels) button.append(name);
          button.addEventListener("pointerdown", event => event.stopPropagation());
          button.addEventListener("click", event => {
            event.stopPropagation();
            latest.current.onSelect(market.id);
          });
          return button;
        })
        .htmlElementVisibilityModifier((element, visible) => { element.hidden = !visible; });

      const resize = () => {
        const { clientWidth: width, clientHeight: height } = node;
        if (!width || !height) return;
        const ratio = Math.min(Math.max(window.devicePixelRatio || 1, 1.4), 2, 2600 / Math.max(width, height));
        if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
        globe.width(width).height(height);
      };
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(node);
      globe.controls().enablePan = false;
      renderMarkets(globe, latest.current, node);
    }

    void mount().catch(() => { if (!disposed) onFailure(); });
    return () => {
      disposed = true;
      clearTimeout(deadline);
      if (paint !== undefined) cancelAnimationFrame(paint);
      observer?.disconnect();
      canvas?.removeEventListener("webglcontextlost", lost);
      instance.current?._destructor();
      instance.current = null;
      node.replaceChildren();
    };
  }, [onFailure, onReady]);

  return <>
    <div ref={host} className="fs-globe" aria-label="3D 市场地球" />
    {ready ? <MapControls reset={() => instance.current?.pointOfView(defaultView, 300)} zoom={factor => {
      const globe = instance.current;
      if (!globe) return;
      const { altitude } = globe.pointOfView();
      globe.pointOfView({ altitude: Math.max(0.35, Math.min(5, altitude / factor)) }, 240);
    }} /> : null}
  </>;
}
