import { useEffect, useRef, useState, type RefObject } from "react";
import type { Map as LibreMap, Marker as LibreMarker, ExpressionSpecification } from "maplibre-gl";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import worldUrl from "./world-50m.geojson?url";
import { marketLabel, markerSize, type RegionId } from "./data";
import { MapControls, marketStyle, placeLabels, type MapProps } from "./FlatMap";

export type FlatCamera = { lng: number; lat: number; zoom: number };
const defaultCenter: [number, number] = [0, 14];
const worldBounds: [[number, number], [number, number]] = [[-180, -85.051129], [180, 85.051129]];
const CONTOUR = "country-outline";
const LAND = "country-land";

type FlatMapProps = MapProps & {
  camera: RefObject<FlatCamera | undefined>;
  onReady: () => void;
  onFailure: () => void;
};

function readPalette(node: HTMLElement) {
  const theme = getComputedStyle(node);
  return (name: string) => theme.getPropertyValue(name).trim();
}

function updateBoundaries(map: LibreMap, props: MapProps, node: HTMLElement) {
  const palette = readPalette(node);
  const active = props.markets.map(market => market.id);
  const fill: ExpressionSpecification = ["case",
    ["==", ["get", "id"], props.selected ?? ""], palette("--map-selection"),
    ["in", ["get", "id"], ["literal", active]], palette("--map-market"),
    palette("--map-land"),
  ];
  map.setPaintProperty(LAND, "fill-color", fill);
  map.setLayoutProperty(CONTOUR, "visibility", props.boundaries ? "visible" : "none");
}

function minZoom(node: HTMLElement) {
  return Math.max(-1, Math.log2(Math.max(1, node.clientHeight, node.clientWidth) / 512));
}

function overviewZoom(node: HTMLElement) {
  // Leave room to pan on tall canvases without magnifying the desktop overview.
  return Math.max(minZoom(node), Math.log2(Math.max(1, node.clientHeight) / 512) + 0.14);
}

export default function MapLibreMap({ camera, onReady, onFailure, ...props }: FlatMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<LibreMap | null>(null);
  const markerClass = useRef<typeof LibreMarker | null>(null);
  const latest = useRef(props);
  const [ready, setReady] = useState(false);

  useEffect(() => { latest.current = props; }, [props]);

  useEffect(() => {
    const node = host.current!;
    let disposed = false;
    let resize: ResizeObserver | undefined;
    let canvas: HTMLCanvasElement | undefined;
    const fail = () => { if (!disposed) onFailure(); };
    const loseContext = (event: Event) => { event.preventDefault(); fail(); };
    const deadline = window.setTimeout(fail, 15000);

    async function mount() {
      const [{ Map, Marker, setWorkerUrl }] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
      if (disposed) return;
      setWorkerUrl(mapWorkerUrl);
      const palette = readPalette(node);
      const saved = camera.current;
      const map = new Map({
        container: node,
        style: {
          version: 8,
          sources: { countries: { type: "geojson", data: worldUrl, maxzoom: 8 } },
          layers: [
            { id: "ocean", type: "background", paint: { "background-color": palette("--map-paper") } },
            { id: LAND, type: "fill", source: "countries", paint: { "fill-color": palette("--map-land") } },
            { id: CONTOUR, type: "line", source: "countries", paint: { "line-color": palette("--map-border"), "line-width": 0.75 } },
          ],
        },
        center: saved ? [saved.lng, saved.lat] : defaultCenter,
        zoom: saved?.zoom ?? overviewZoom(node),
        minZoom: minZoom(node),
        maxZoom: 8,
        maxBounds: worldBounds,
        renderWorldCopies: false,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        trackResize: false,
      });
      markerClass.current = Marker;
      instance.current = map;
      map.touchZoomRotate.disableRotation();
      canvas = map.getCanvas();
      canvas.setAttribute("aria-label", "2D 市场地图");
      canvas.addEventListener("webglcontextlost", loseContext);
      map.on("error", event => {
        console.warn("MapLibre fell back to SVG", event.error);
        fail();
      });
      const saveCamera = () => {
        const center = map.getCenter();
        camera.current = { lng: center.lng, lat: center.lat, zoom: map.getZoom() };
      };
      map.on("moveend", saveCamera);
      map.on("load", () => {
        if (disposed) return;
        window.clearTimeout(deadline);
        saveCamera();
        updateBoundaries(map, latest.current, node);
        map.on("click", LAND, event => {
          const id = event.features?.[0]?.properties?.id as RegionId | undefined;
          if (id && latest.current.markets.some(market => market.id === id)) latest.current.onSelect(id);
        });
        map.on("mousemove", LAND, event => {
          const id = event.features?.[0]?.properties?.id;
          map.getCanvas().style.cursor = latest.current.markets.some(market => market.id === id) ? "pointer" : "";
        });
        map.on("mouseleave", LAND, () => { map.getCanvas().style.cursor = ""; });
        setReady(true);
      });
      resize = new ResizeObserver(() => {
        if (!node.clientWidth || !node.clientHeight) return;
        map.resize();
        map.setMinZoom(minZoom(node));
      });
      resize.observe(node);
    }

    void mount().catch(error => {
      if (disposed) return;
      console.warn("MapLibre initialization fell back to SVG", error);
      fail();
    });
    return () => {
      disposed = true;
      window.clearTimeout(deadline);
      resize?.disconnect();
      canvas?.removeEventListener("webglcontextlost", loseContext);
      instance.current?.remove();
      instance.current = null;
    };
  }, [camera, onFailure]);

  useEffect(() => {
    const map = instance.current;
    const Marker = markerClass.current;
    if (!ready || !map || !Marker) return;
    const view = latest.current;
    const markers: LibreMarker[] = [];
    const add = (element: HTMLElement, lng: number, lat: number) => {
      markers.push(new Marker({ element, anchor: "center" }).setLngLat([lng, lat]).addTo(map));
    };

    updateBoundaries(map, view, host.current!);
    if (view.labels) {
      for (const [name, lng, lat] of placeLabels) {
        const label = document.createElement("span");
        label.className = "fs-native-label";
        label.textContent = name;
        label.setAttribute("aria-hidden", "true");
        add(label, lng, lat);
      }
    }
    for (const signal of view.signals) {
      const element = document.createElement("span");
      element.className = `fs-native-signal ${signal.tone} ${signal.shape}`;
      element.title = `样本信号 · ${signal.region}`;
      element.setAttribute("aria-hidden", "true");
      element.addEventListener("click", event => {
        event.stopPropagation();
        latest.current.onSelect(signal.region);
      });
      add(element, signal.lng, signal.lat);
    }
    for (const market of view.points) {
      const button = document.createElement("button");
      button.type = "button";
      const selected = view.selected === market.id;
      button.className = `fs-native-market ${marketStyle(market)}${selected ? " selected" : ""}`;
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute("aria-label", marketLabel(market));
      button.title = marketLabel(market);
      button.style.setProperty("--diameter", `${markerSize(market) * 1.8}px`);
      if (view.labels) {
        const label = document.createElement("span");
        label.textContent = market.name;
        button.append(label);
      }
      button.addEventListener("click", event => {
        event.stopPropagation();
        latest.current.onSelect(market.id);
      });
      add(button, market.lng, market.lat);
    }
    return () => markers.forEach(marker => marker.remove());
  }, [ready, props.markets, props.points, props.signals, props.boundaries, props.labels, props.selected]);

  useEffect(() => { if (ready) onReady(); }, [ready, onReady]);

  return <>
    <div ref={host} className="fs-native-map" />
    {ready && <MapControls zoom={factor => {
      const map = instance.current;
      map?.zoomTo(map.getZoom() + Math.log2(factor), { duration: 220 });
    }} reset={() => {
      instance.current?.easeTo({ center: defaultCenter, zoom: overviewZoom(host.current!), duration: 360 });
    }} />}
  </>;
}
