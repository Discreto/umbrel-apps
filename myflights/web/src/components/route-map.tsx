/**
 * The route on a real map: OpenStreetMap tiles (fetched and cached by the Umbrel, see server routes/tiles.ts),
 * the great-circle line between the two airports and, while the flight is in the air, where it should be by
 * now (worked out from the times, not live tracking). Web Mercator, zoomed to fit the route.
 */
import { Plane } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { when, type Flight } from "@/lib/flights";
import { t } from "@/lib/i18n";

export const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
export const TILE = 256;

/** Points along the great circle from a to b ([lon, lat]), longitudes unwrapped across the date line. */
export function greatCircle(a: [number, number], b: [number, number], n = 96): [number, number][] {
  const [l1, p1] = [rad(a[0]), rad(a[1])], [l2, p2] = [rad(b[0]), rad(b[1])];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  const out: [number, number][] = [];
  if (d < 1e-6) return [a, b];
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    out.push([deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))]);
  }
  for (let i = 1; i < out.length; i++) { const dl = out[i]![0] - out[i - 1]![0]; if (dl > 180) out[i]![0] -= 360; else if (dl < -180) out[i]![0] += 360; }
  return out;
}
/** World pixel position at zoom z. */
export const project = (lon: number, lat: number, z: number) => {
  const s = TILE * 2 ** z, l = Math.max(-85, Math.min(85, lat));
  return { x: ((lon + 180) / 360) * s, y: ((1 - Math.log(Math.tan(rad(l)) + 1 / Math.cos(rad(l))) / Math.PI) / 2) * s };
};

export function RouteMap({ f }: { f: Flight }) {
  const [now, setNow] = useState(Date.now());
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(h); }, []);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver((e) => setW(Math.round(e[0]!.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  if (f.dep.lat === null || f.dep.lon === null || f.arr.lat === null || f.arr.lon === null) return null;
  const H = Math.round(Math.min(360, Math.max(220, w * 0.45)));
  const pts = greatCircle([f.dep.lon, f.dep.lat], [f.arr.lon, f.arr.lat]);
  // the highest zoom where the whole route fits with some margin
  let z = 10;
  for (; z > 1; z--) {
    const xs = pts.map((p) => project(p[0], p[1], z)), minX = Math.min(...xs.map((p) => p.x)), maxX = Math.max(...xs.map((p) => p.x));
    const minY = Math.min(...xs.map((p) => p.y)), maxY = Math.max(...xs.map((p) => p.y));
    if (maxX - minX <= w * 0.75 && maxY - minY <= H * 0.7) break;
  }
  const P = pts.map((p) => project(p[0], p[1], z));
  const cx = (Math.min(...P.map((p) => p.x)) + Math.max(...P.map((p) => p.x))) / 2, cy = (Math.min(...P.map((p) => p.y)) + Math.max(...P.map((p) => p.y))) / 2;
  const ox = cx - w / 2, oy = cy - H / 2, n = 2 ** z;
  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++) for (let ty = Math.max(0, Math.floor(oy / TILE)); ty <= Math.min(n - 1, Math.floor((oy + H) / TILE)); ty++)
    tiles.push({ key: `${tx}/${ty}`, src: `/api/map-tiles/${z}/${((tx % n) + n) % n}/${ty}.png`, left: tx * TILE - ox, top: ty * TILE - oy });
  const xy = (i: number) => ({ x: P[i]!.x - ox, y: P[i]!.y - oy });
  const line = (from: number, to: number) => P.slice(from, to + 1).map((_, k) => { const p = xy(from + k); return `${k ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" ");
  const dep = when(f.dep), arr = when(f.arr);
  const flying = !!f.dep.actual && !f.arr.actual && !f.over && !!dep && !!arr && now > dep && now < arr;
  const frac = flying ? (now - dep!) / (arr! - dep!) : f.arr.actual || f.over ? 1 : 0;
  const at = Math.round(frac * (P.length - 1)), here = xy(at), next = xy(Math.min(P.length - 1, at + 1));
  const angle = deg(Math.atan2(next.y - here.y, next.x - here.x));
  const a = xy(0), b = xy(P.length - 1);
  return <figure className="flex flex-col gap-1.5">
    <div ref={box} className="relative w-full overflow-hidden rounded-lg border bg-[#aad3df]" style={{ height: H }} role="img" aria-label={t("Route from {a} to {b}", { a: f.dep.iata, b: f.arr.iata })}>
      {tiles.map((tl) => <img key={tl.key} src={tl.src} alt="" width={TILE} height={TILE} draggable={false} loading="lazy" className="pointer-events-none absolute max-w-none select-none dark:brightness-[.75] dark:contrast-[1.1]" style={{ left: tl.left, top: tl.top }} />)}
      <svg className="absolute inset-0 size-full" viewBox={`0 0 ${w} ${H}`}>
        <path d={line(0, P.length - 1)} fill="none" stroke="#1e293b" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 5" />
        {frac > 0 && <path d={line(0, at)} fill="none" stroke="#2563eb" strokeWidth={3.5} strokeLinecap="round" />}
        {[{ p: a, label: f.dep.iata }, { p: b, label: f.arr.iata }].map(({ p, label }, i) => <g key={i}>
          <circle cx={p.x} cy={p.y} r={6} fill="#fff" stroke="#1e293b" strokeWidth={2.5} />
          <rect x={p.x - 20} y={p.y - 30} width={40} height={18} rx={9} fill="#1e293b" fillOpacity={0.85} />
          <text x={p.x} y={p.y - 17} textAnchor="middle" fill="#fff" fontSize={12} fontWeight={600}>{label}</text>
        </g>)}
        {flying && <g transform={`translate(${here.x},${here.y}) rotate(${angle + 45})`}><circle r={13} fill="#2563eb" fillOpacity={0.18} /><Plane x={-10} y={-10} width={20} height={20} fill="#2563eb" stroke="#1e3a8a" /></g>}
      </svg>
      <span className="absolute right-1 bottom-1 rounded bg-white/80 px-1.5 text-[10px] text-neutral-700">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a></span>
    </div>
    {flying && <figcaption className="text-xs text-muted-foreground">{t("Estimated position from the times, not live tracking.")}</figcaption>}
  </figure>;
}
