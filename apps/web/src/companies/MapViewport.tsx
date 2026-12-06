import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FlatMap, type MapProps } from "./FlatMap";
import GlobeMap from "./GlobeMap";
import MapLibreMap, { type FlatCamera } from "./MapLibreMap";
import type { MapView } from "./route";

type Frame = { visible?: MapView; retiring?: MapView };
const engines = ["2d", "3d"] as const;

function SvgFallback({ onReady, ...props }: MapProps & { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return <FlatMap {...props} />;
}

export default function MapViewport({ view, onVisible, onGlobeFailure, ...props }: MapProps & {
  view: MapView;
  onVisible: (view: MapView) => void;
  onGlobeFailure: () => void;
}) {
  const request = useRef(view);
  const flatCamera = useRef<FlatCamera | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>({});
  const [flatFallback, setFlatFallback] = useState(false);

  useLayoutEffect(() => {
    request.current = view;
    setFrame(previous => previous.retiring === view ? { visible: view, retiring: previous.visible } : previous);
  }, [view]);

  const show = useCallback((engine: MapView) => {
    if (request.current !== engine) return;
    setFrame(previous => previous.visible === engine ? previous : { visible: engine, retiring: previous.visible });
  }, []);
  const showFlat = useCallback(() => show("2d"), [show]);
  const showGlobe = useCallback(() => show("3d"), [show]);
  const useSvg = useCallback(() => setFlatFallback(true), []);

  useEffect(() => {
    if (!frame.retiring) return;
    const delay = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 380;
    const timer = window.setTimeout(() => {
      setFrame(previous => previous === frame ? { visible: previous.visible } : previous);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [frame]);

  useLayoutEffect(() => {
    if (frame.visible) onVisible(frame.visible);
  }, [frame.visible, onVisible]);

  const waiting = frame.visible !== view;

  return <>
    {engines.map(engine => {
      const visible = frame.visible === engine;
      const retiring = frame.retiring === engine && view !== engine;
      if (engine !== view && !visible && !retiring) return null;
      const phase = visible ? frame.retiring && !waiting ? "entering" : "visible" : retiring ? "retiring" : "preparing";

      return <div key={engine} className={`fs-map-plane ${phase}${visible && waiting ? " waiting" : ""}`}
        data-engine={engine} inert={!visible || waiting}>
        {engine === "3d"
          ? <GlobeMap {...props} startCenter={flatCamera.current} onReady={showGlobe} onFailure={onGlobeFailure} />
          : flatFallback
            ? <SvgFallback {...props} onReady={showFlat} />
            : <MapLibreMap {...props} camera={flatCamera} onReady={showFlat} onFailure={useSvg} />}
      </div>;
    })}
    {waiting && <div className="fs-view-loading" role="status">{view === "3d" ? "正在载入 3D 地球…" : "正在载入 2D 地图…"}</div>}
  </>;
}
