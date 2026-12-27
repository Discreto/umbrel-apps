/** A trip's flights on a map you can drag and zoom: great-circle lines and airports. It opens with the whole route in
 *  view, to the right of whatever covers its left side (`inset`). */
import { LocateFixed, Minus, Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { greatCircle, project, TILE } from "@/components/route-map";
import { t } from "@/lib/i18n";
import { MAX_ZOOM, tilesFor } from "@/lib/tiles";
import type { Leg } from "@/lib/trips";
import { useSize } from "@/lib/use-size";
import { cn } from "@/lib/utils";

const MIN_ZOOM = 2;

export function TripMap({ legs, inset = 0, className }: { legs: Leg[]; inset?: number; className?: string }) {
  const { ref, w, h } = useSize<HTMLDivElement>();
  // where the person moved it to: a zoom and the world position (0-1) in the middle; null = the whole route
  const [moved, setMoved] = useState<{ z: number; x: number; y: number } | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const lines = legs.map((l) => greatCircle([l.from.lon, l.from.lat], [l.to.lon, l.to.lat], 64));
  const fit = () => {
    const room = w - inset, pts = lines.flat();
    let z = 8;
    for (; z > MIN_ZOOM; z--) {
      const p = pts.map((q) => project(q[0], q[1], z)), xs = p.map((q) => q.x), ys = p.map((q) => q.y);
      if (Math.max(...xs) - Math.min(...xs) <= room * 0.75 && Math.max(...ys) - Math.min(...ys) <= h * 0.65) break;
    }
    const p = pts.map((q) => project(q[0], q[1], z)), xs = p.map((q) => q.x), ys = p.map((q) => q.y), size = TILE * 2 ** z;
    return { z, x: ((Math.min(...xs) + Math.max(...xs)) / 2 - inset / 2) / size, y: (Math.min(...ys) + Math.max(...ys)) / 2 / size };
  };
  const at = w && h ? moved ?? fit() : null;
  const size = at ? TILE * 2 ** at.z : 1;
  const ox = at ? at.x * size - w / 2 : 0, oy = at ? at.y * size - h / 2 : 0;
  const xy = (lon: number, lat: number) => { const p = project(lon, lat, at!.z); return { x: p.x - ox, y: p.y - oy }; };
  const zoom = (by: number) => at && setMoved({ ...at, z: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, at.z + by)) });
  const stops = [...new Map(legs.flatMap((l) => [l.from, l.to]).map((s) => [s.iata, s])).values()];
  const names = stops.map((s) => s.iata).join(", ");

  return <div ref={ref} className={cn("trip-map relative isolate touch-pan-y overflow-hidden bg-[#dfe3e6] dark:bg-[#1c1d1f]", className)}>
    {at && <>
      <div className="absolute inset-0 cursor-grab active:cursor-grabbing" role="img" aria-label={t("Map of {x}", { x: names })}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: at.x, y: at.y }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) setMoved({ z: at.z, x: d.x - (e.clientX - d.px) / size, y: Math.max(0, Math.min(1, d.y - (e.clientY - d.py) / size)) }); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div className="map-tiles pointer-events-none absolute inset-0">{tilesFor(ox, oy, w, h, at.z).map((x) =>
          <img key={x.key} src={x.src} alt="" width={TILE} height={TILE} draggable={false} className="absolute max-w-none select-none" style={{ left: x.left, top: x.top }} />)}</div>
        <svg className="pointer-events-none absolute inset-0 size-full">
          {lines.map((pts, i) => <path key={i} fill="none" stroke="#3b82f6" strokeWidth={3} strokeLinecap="round"
            d={pts.map((p, k) => { const q = xy(p[0], p[1]); return `${k ? "L" : "M"}${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(" ")} />)}
          {stops.map((s) => { const p = xy(s.lon, s.lat); return <g key={s.iata}>
            <circle cx={p.x} cy={p.y} r={7} fill="#171717" stroke="#fff" strokeWidth={3} />
            <rect x={p.x - 22} y={p.y - 34} width={44} height={20} rx={10} fill="#171717" />
            <text x={p.x} y={p.y - 20} textAnchor="middle" fill="#fff" fontSize={12} fontWeight={600}>{s.iata}</text>
          </g>; })}
        </svg>
      </div>
      <div className="absolute top-4 right-4 flex flex-col gap-2">
        <MapButton label={t("Zoom in")} onClick={() => zoom(1)} disabled={at.z >= MAX_ZOOM}><Plus /></MapButton>
        <MapButton label={t("Zoom out")} onClick={() => zoom(-1)} disabled={at.z <= MIN_ZOOM}><Minus /></MapButton>
        {moved && <MapButton label={t("Show the whole route")} onClick={() => setMoved(null)}><LocateFixed /></MapButton>}
      </div>
    </>}
    <span className="absolute right-2 bottom-2 rounded-full bg-white/85 px-2 py-0.5 text-[10px] text-neutral-700">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a></span>
  </div>;
}

function MapButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
    className="flex size-9 items-center justify-center rounded-full bg-card text-foreground shadow-border-sm hover:bg-accent disabled:opacity-50 [&_svg]:size-4">{children}</button>;
}
