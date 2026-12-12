/**
 * Every route flown (or to fly) on one map, for Statistics: great-circle lines that get thicker the more often
 * a route is flown, and airports as dots that grow with their number of flights. The busiest airports are
 * labelled; hovering a line or dot names it. Same map tiles as a flight's own map (cached by the Umbrel).
 */
import { useEffect, useRef, useState } from "react";
import { greatCircle, project, TILE } from "@/components/route-map";
import { plural, t } from "@/lib/i18n";

export interface MapAirport { iata: string; name: string; city: string; lat: number | null; lon: number | null; count: number }
export interface MapRoute { a: string; b: string; count: number }

const LABELS = 10;

export function RoutesMap({ airports, routes }: { airports: MapAirport[]; routes: MapRoute[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver((e) => setW(Math.round(e[0]!.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const at = new Map(airports.filter((a) => a.lat !== null && a.lon !== null).map((a) => [a.iata, a]));
  if (!at.size) return <p className="py-6 text-center text-sm text-muted-foreground">{t("The map needs flights with known airports.")}</p>;
  const H = Math.round(Math.min(440, Math.max(260, w * 0.5)));
  const lines = routes.map((r) => ({ r, pts: greatCircle([at.get(r.a)!.lon!, at.get(r.a)!.lat!], [at.get(r.b)!.lon!, at.get(r.b)!.lat!], 64) }));
  const all: [number, number][] = [...lines.flatMap((l) => l.pts), ...[...at.values()].map((a) => [a.lon!, a.lat!] as [number, number])];
  // the highest zoom where everything fits with some margin (a single airport: a regional view)
  let z = 7;
  for (; z > 1; z--) {
    const xs = all.map((p) => project(p[0], p[1], z));
    if (Math.max(...xs.map((p) => p.x)) - Math.min(...xs.map((p) => p.x)) <= w * 0.85 && Math.max(...xs.map((p) => p.y)) - Math.min(...xs.map((p) => p.y)) <= H * 0.75) break;
  }
  const P = all.map((p) => project(p[0], p[1], z));
  const cx = (Math.min(...P.map((p) => p.x)) + Math.max(...P.map((p) => p.x))) / 2, cy = (Math.min(...P.map((p) => p.y)) + Math.max(...P.map((p) => p.y))) / 2;
  const n = 2 ** z, ox = cx - w / 2, oy = Math.max(0, Math.min(n * TILE - H, cy - H / 2));
  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++) for (let ty = Math.max(0, Math.floor(oy / TILE)); ty <= Math.min(n - 1, Math.floor((oy + H) / TILE)); ty++)
    tiles.push({ key: `${tx}/${ty}`, src: `/api/map-tiles/${z}/${((tx % n) + n) % n}/${ty}.png`, left: tx * TILE - ox, top: ty * TILE - oy });
  const xy = (lon: number, lat: number) => { const p = project(lon, lat, z); return { x: p.x - ox, y: p.y - oy }; };
  const maxRoute = Math.max(1, ...routes.map((r) => r.count)), maxAirport = Math.max(1, ...airports.map((a) => a.count));
  const dots = [...at.values()].sort((a, b) => a.count - b.count);
  // label the busiest airports, skipping any label that would overlap one already placed
  const labelled = new Set<string>(), boxes: { x: number; y: number }[] = [];
  for (const a of [...at.values()].sort((a, b) => b.count - a.count)) {
    if (labelled.size >= LABELS) break;
    const p = xy(a.lon!, a.lat!);
    if (boxes.some((b) => Math.abs(b.x - p.x) < 40 && Math.abs(b.y - p.y) < 22)) continue;
    boxes.push(p); labelled.add(a.iata);
  }
  return <figure className="flex flex-col gap-1.5">
    <div ref={box} className="relative w-full overflow-hidden rounded-lg border bg-[#aad3df]" style={{ height: H }} role="img"
      aria-label={t("Map of {a} and {b}", { a: plural(routes.length, "{n} route", "{n} routes"), b: plural(at.size, "{n} airport", "{n} airports") })}>
      {tiles.map((tl) => <img key={tl.key} src={tl.src} alt="" width={TILE} height={TILE} draggable={false} loading="lazy" className="pointer-events-none absolute max-w-none select-none dark:brightness-[.75] dark:contrast-[1.1]" style={{ left: tl.left, top: tl.top }} />)}
      <svg className="absolute inset-0 size-full" viewBox={`0 0 ${w} ${H}`}>
        {lines.sort((a, b) => a.r.count - b.r.count).map(({ r, pts }) => {
          const d = pts.map((p, i) => { const q = xy(p[0], p[1]); return `${i ? "L" : "M"}${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(" ");
          return <g key={`${r.a}-${r.b}`}>
            <path d={d} fill="none" stroke="#1570ef" strokeOpacity={0.75} strokeWidth={1.5 + 3 * (r.count / maxRoute)} strokeLinecap="round" />
            {/* a wider invisible line is easier to hover */}
            <path d={d} fill="none" stroke="transparent" strokeWidth={12}><title>{`${r.a} ⇄ ${r.b}: ${plural(r.count, "{n} flight", "{n} flights")}`}</title></path>
          </g>;
        })}
        {dots.map((a) => { const p = xy(a.lon!, a.lat!), rr = 3.5 + 4.5 * Math.sqrt(a.count / maxAirport); return <g key={a.iata}>
          <circle cx={p.x} cy={p.y} r={rr} fill="#fff" stroke="#1e293b" strokeWidth={2}><title>{`${a.iata} · ${a.city || a.name}: ${plural(a.count, "{n} flight", "{n} flights")}`}</title></circle>
          {labelled.has(a.iata) && <g pointerEvents="none">
            <rect x={p.x - 18} y={p.y - rr - 21} width={36} height={16} rx={8} fill="#1e293b" fillOpacity={0.85} />
            <text x={p.x} y={p.y - rr - 9} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={600}>{a.iata}</text>
          </g>}
        </g>; })}
      </svg>
      <span className="absolute right-1 bottom-1 rounded bg-white/80 px-1.5 text-[10px] text-neutral-700">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a></span>
    </div>
    <figcaption className="text-xs text-muted-foreground">{t("Thicker lines are routes you fly more often; bigger dots are airports you use more.")}</figcaption>
  </figure>;
}
