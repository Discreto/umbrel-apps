import { useEffect, useRef, useState } from "react";

/** An element's size in whole pixels, kept up to date; 0 × 0 until it is on screen. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setSize({ w: Math.round(e[0]!.contentRect.width), h: Math.round(e[0]!.contentRect.height) }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}
