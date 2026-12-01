/**
 * The route on a simple map: the great-circle line between the two airports and, while the flight is in
 * the air, where it should be by now (worked out from the times, not live tracking). Pure SVG: no map tiles
 * or outside requests.
 */
import { Plane } from "lucide-react";
import { useEffect, useState } from "react";
import { when, type Flight } from "@/lib/flights";
import { t } from "@/lib/i18n";

const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;

/** Points along the great circle from a to b ([lon, lat]). */
function greatCircle(a: [number, number], b: [number, number], n = 64): [number, number][] {
  const [l1, p1] = [rad(a[0]), rad(a[1])], [l2, p2] = [rad(b[0]), rad(b[1])];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  if (d < 1e-6) return [a, b];
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    out.push([deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))]);
  }
  return out;
}

export function RouteMap({ f }: { f: Flight }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(h); }, []);
  if (f.dep.lat === null || f.dep.lon === null || f.arr.lat === null || f.arr.lon === null) return null;
  const pts = greatCircle([f.dep.lon, f.dep.lat], [f.arr.lon, f.arr.lat]);
  // keep the line continuous across the date line
  for (let i = 1; i < pts.length; i++) { const d = pts[i]![0] - pts[i - 1]![0]; if (d > 180) pts[i]![0] -= 360; else if (d < -180) pts[i]![0] += 360; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const pad = Math.max(4, (Math.max(...xs) - Math.min(...xs)) * 0.18, (Math.max(...ys) - Math.min(...ys)) * 0.3);
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  // a wide, short box (about 2.6:1)
  const W = 520, H = 200, want = W / H;
  if ((x1 - x0) / (y1 - y0) < want) { const c = (x0 + x1) / 2, w = (y1 - y0) * want; x0 = c - w / 2; x1 = c + w / 2; }
  else { const c = (y0 + y1) / 2, h = (x1 - x0) / want; y0 = c - h / 2; y1 = c + h / 2; }
  const px = (lon: number) => ((lon - x0) / (x1 - x0)) * W, py = (lat: number) => ((y1 - lat) / (y1 - y0)) * H;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(" ");
  const step = (x1 - x0) > 60 ? 20 : (x1 - x0) > 25 ? 10 : 5;
  const grid: number[][] = [[], []];
  for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) grid[0]!.push(v);
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) grid[1]!.push(v);
  const dep = when(f.dep), arr = when(f.arr);
  const flying = !!f.dep.actual && !f.arr.actual && !f.over && dep && arr && now > dep && now < arr;
  const frac = flying ? (now - dep!) / (arr! - dep!) : f.arr.actual || f.over ? 1 : 0;
  const at = pts[Math.round(frac * (pts.length - 1))]!, next = pts[Math.min(pts.length - 1, Math.round(frac * (pts.length - 1)) + 1)]!;
  const angle = deg(Math.atan2(py(next[1]) - py(at[1]), px(next[0]) - px(at[0])));
  const done = pts.slice(0, Math.round(frac * (pts.length - 1)) + 1).map((p, i) => `${i ? "L" : "M"}${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(" ");
  return <figure className="flex flex-col gap-1.5">
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg border bg-container-inset" role="img" aria-label={t("Route from {a} to {b}", { a: f.dep.iata, b: f.arr.iata })}>
      {grid[0]!.map((v) => <line key={`x${v}`} x1={px(v)} x2={px(v)} y1={0} y2={H} className="stroke-border" strokeWidth={0.6} />)}
      {grid[1]!.map((v) => <line key={`y${v}`} y1={py(v)} y2={py(v)} x1={0} x2={W} className="stroke-border" strokeWidth={0.6} />)}
      <path d={path} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="4 4" />
      {frac > 0 && <path d={done} fill="none" className="stroke-primary" strokeWidth={2.5} strokeLinecap="round" />}
      {[[f.dep, pts[0]!], [f.arr, pts[pts.length - 1]!]].map(([p, xy], i) => <g key={i}>
        <circle cx={px((xy as number[])[0]!)} cy={py((xy as number[])[1]!)} r={5} className="fill-card stroke-foreground" strokeWidth={2} />
        <text x={px((xy as number[])[0]!)} y={py((xy as number[])[1]!) - 10} textAnchor="middle" className="fill-foreground text-[13px] font-medium">{(p as Flight["dep"]).iata}</text>
      </g>)}
      {flying && <g transform={`translate(${px(at[0])},${py(at[1])}) rotate(${angle + 45})`}><Plane x={-9} y={-9} width={18} height={18} className="fill-primary stroke-primary" /></g>}
    </svg>
    {flying && <figcaption className="text-xs text-muted-foreground">{t("Estimated position from the times, not live tracking.")}</figcaption>}
  </figure>;
}
