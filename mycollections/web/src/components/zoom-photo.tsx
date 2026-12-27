/**
 * A photo you can zoom into (1.22.0, shared by the photo viewer and the item viewer since 1.23.0): pinch, double-tap
 * (or double-click), the mouse wheel or `zoomBy`; drag to move around while zoomed in. At its own size a sideways
 * swipe calls `onSwipe` (1 = next, −1 = previous).
 */
import { useImperativeHandle, useRef, useState, type Ref } from "react";

export const MAX_ZOOM = 6;
type View = { s: number; x: number; y: number };
const ONE: View = { s: 1, x: 0, y: 0 };
export interface ZoomHandle { zoomBy: (k: number) => void; scale: number }

export function ZoomPhoto({ src, alt = "", onSwipe, onScale, ref }: { src: string; alt?: string; onSwipe?: (d: 1 | -1) => void; onScale?: (s: number) => void; ref?: Ref<ZoomHandle> }) {
  const [v, setView] = useState<View>(ONE);
  const setV = (n: View) => { setView(n); onScale?.(n.s); };
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; startY: number; dist: number; view: View; mid: { x: number; y: number }; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const area = useRef<HTMLDivElement>(null);

  /** Zoom to `s` around a point of the screen (the photo's centre when none), keeping that point where it is. */
  const zoomTo = (s: number, at?: { x: number; y: number }, from: View = v) => {
    const n = Math.min(MAX_ZOOM, Math.max(1, s));
    if (n === 1) return setV(ONE);
    const b = area.current?.getBoundingClientRect();
    const cx = at && b ? at.x - (b.left + b.width / 2) : 0, cy = at && b ? at.y - (b.top + b.height / 2) : 0;
    const k = n / from.s;
    setV({ s: n, x: cx - (cx - from.x) * k, y: cy - (cy - from.y) * k });
  };
  useImperativeHandle(ref, () => ({ zoomBy: (k: number) => zoomTo(v.s * k), scale: v.s }), [v]);
  const pts = () => [...pointers.current.values()];
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pts();
    const mid = p.length > 1 ? { x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 } : p[0]!;
    gesture.current = { startX: e.clientX, startY: e.clientY, dist: p.length > 1 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0, view: v, mid, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pts();
    if (p.length > 1 && g.dist) { g.moved = true; zoomTo(g.view.s * (Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) / g.dist), g.mid, g.view); return; }
    if (Math.hypot(e.clientX - g.mid.x, e.clientY - g.mid.y) > 6) g.moved = true;
    if (g.view.s > 1) setV({ ...g.view, x: g.view.x + e.clientX - g.mid.x, y: g.view.y + e.clientY - g.mid.y });
  };
  const up = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (!g) return;
    if (pointers.current.size) { const p = pts()[0]!; gesture.current = { ...g, dist: 0, view: v, mid: p }; return; }
    gesture.current = null;
    // a sideways swipe at the photo's own size: the next or previous one; a double-tap zooms in (or back out)
    const dx = e.clientX - g.startX, dy = e.clientY - g.startY;
    if (v.s === 1 && onSwipe && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { onSwipe(dx < 0 ? 1 : -1); return; }
    if (!g.moved) {
      const now = Date.now();
      if (now - lastTap.current < 300) { zoomTo(v.s > 1 ? 1 : 2.5, { x: e.clientX, y: e.clientY }); lastTap.current = 0; } else lastTap.current = now;
    }
  };
  return <div ref={area} className={`relative flex size-full touch-none items-center justify-center overflow-hidden select-none ${v.s > 1 ? "cursor-grab" : "cursor-zoom-in"}`}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={(e) => zoomTo(v.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), { x: e.clientX, y: e.clientY })}>
    <img src={src} alt={alt} className="max-h-full max-w-full object-contain select-none" draggable={false}
      style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transition: gesture.current ? "none" : "transform 120ms ease-out" }} />
  </div>;
}
