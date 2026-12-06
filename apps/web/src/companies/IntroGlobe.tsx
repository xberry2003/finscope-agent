import { useEffect, useRef, useState } from "react";
import { regions } from "./data";

export default function IntroGlobe() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<{ pointerId: number; x: number } | null>(null);
  const rotation = useRef(0.48);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const node = canvas.current!;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const renderRatio = () => Math.min(window.devicePixelRatio || 1, 2, 1600 / Math.max(1, node.clientWidth));
    let disposed = false;
    let renderer: ReturnType<typeof import("cobe").default> | undefined;
    let lastFrame = performance.now();
    let dark = false;
    const observer = new ResizeObserver(() => {
      if (!renderer) return;
      renderer.devicePixelRatio = renderRatio();
      renderer.resize();
    });
    observer.observe(node);
    const contextLost = () => { setReady(false); };
    node.addEventListener("webglcontextlost", contextLost);

    void import("cobe").then(({ default: createGlobe }) => {
      if (disposed) return;
      const pixelRatio = renderRatio();
      const size = Math.max(1, Math.floor(node.clientWidth * pixelRatio));
      renderer = createGlobe(node, {
        devicePixelRatio: pixelRatio,
        width: size,
        height: size,
        phi: rotation.current,
        theta: 0.24,
        dark: 0,
        diffuse: 0.46,
        mapSamples: 18000,
        mapBrightness: 1.25,
        mapBaseBrightness: 0,
        baseColor: [0.99, 0.99, 1],
        markerColor: [0.94, 0.36, 0.08],
        glowColor: [0.96, 0.98, 1],
        markers: regions.map(region => ({ location: [region.lat, region.lng], size: 0.052 })),
        onRender: state => {
          const current = performance.now();
          if (!reducedMotion.matches && !gesture.current) rotation.current += Math.min(36, current - lastFrame) * 0.00022;
          lastFrame = current;
          state.width = node.width;
          state.height = node.height;
          state.phi = rotation.current;
          const nextDark = document.documentElement.dataset.theme === "dark";
          if (dark !== nextDark) {
            dark = nextDark;
            state.dark = dark ? 1 : 0;
            state.baseColor = dark ? [0.58, 0.77, 1] : [0.99, 0.99, 1];
            state.glowColor = dark ? [0.062, 0.114, 0.18] : [0.96, 0.98, 1];
          }
        },
      });
      setReady(true);
    }).catch(() => { if (!disposed) setReady(false); });

    return () => {
      disposed = true;
      observer.disconnect();
      node.removeEventListener("webglcontextlost", contextLost);
      renderer?.destroy();
    };
  }, []);

  return <div className={`fs-home-earth${ready ? " rendered" : ""}`} aria-hidden="true">
    <canvas ref={canvas}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        gesture.current = { pointerId: event.pointerId, x: event.clientX };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const active = gesture.current;
        if (active?.pointerId !== event.pointerId) return;
        rotation.current += (event.clientX - active.x) / 160;
        active.x = event.clientX;
      }}
      onLostPointerCapture={() => { gesture.current = null; }} />
  </div>;
}
