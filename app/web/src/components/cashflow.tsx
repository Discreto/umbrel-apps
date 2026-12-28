/** Cash flow: who paid you on the left, where it went on the right, with bands as thick as the amounts. */
import type { CashFlow, FlowNode } from "@finances/shared";
import { Workflow } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Section, signClass } from "@/components/finance";
import { api, qs } from "@/lib/api";
import { useData } from "@/lib/data";
import { money, moneySigned, pct } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const BAR = 8, GAP = 6, ROW = 36; // a node's width, the space between nodes, and the least height a two-line label needs
const FLOW_HEIGHT = 280;

interface Placed { node: FlowNode; /** its row */ top: number; row: number; /** its bar */ y: number; h: number; /** where its band meets the middle */ mid: number }
function place(nodes: FlowNode[], total: number, height: number, midTop: number): Placed[] {
  const rows = nodes.map((n) => Math.max(ROW, (n.amountCents / total) * FLOW_HEIGHT));
  let y = (height - rows.reduce((a, r) => a + r, 0) - GAP * (nodes.length - 1)) / 2, mid = midTop;
  return nodes.map((node, i) => {
    const h = Math.max(1, (node.amountCents / total) * FLOW_HEIGHT), p = { node, top: y, row: rows[i], y: y + (rows[i] - h) / 2, h, mid };
    y += rows[i] + GAP; mid += (node.amountCents / total) * FLOW_HEIGHT;
    return p;
  });
}
const band = (x1: number, y1: number, x2: number, y2: number, h: number) => {
  const c = (x1 + x2) / 2;
  return `M${x1},${y1}C${c},${y1} ${c},${y2} ${x2},${y2}L${x2},${y2 + h}C${c},${y2 + h} ${c},${y1 + h} ${x1},${y1 + h}Z`;
};
const heightOf = (nodes: FlowNode[], total: number) => nodes.reduce((a, n) => a + Math.max(ROW, (n.amountCents / total) * FLOW_HEIGHT), 0) + GAP * Math.max(0, nodes.length - 1);

function Flow({ data, onPick }: { data: CashFlow; onPick: (params: Record<string, string>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current!, seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el); setWidth(el.clientWidth);
    return () => seen.disconnect();
  }, []);
  const total = data.totalCents, height = Math.max(FLOW_HEIGHT, heightOf(data.from, total), heightOf(data.to, total)), midTop = (height - FLOW_HEIGHT) / 2;
  const labels = Math.min(220, width * 0.42), right = width - labels - BAR, middle = Math.round(right * (width < 500 ? 0.62 : 0.5));
  const from = place(data.from, total, height, midTop), to = place(data.to, total, height, midTop);
  const nameOf = (n: FlowNode, side: "from" | "to") => (n.kind === "savings" ? t(side === "to" ? "Left over" : "From savings") : n.kind === "other" ? t(side === "to" ? "Other categories" : "Other income") : n.kind === "category" ? t(n.name) : n.name);
  const label = (p: Placed, side: "from" | "to") => {
    const n = p.node, name = nameOf(n, side), own = n.kind === "payer" && !!n.name;
    const params: Record<string, string> | null = own ? { q: n.name } : n.kind === "category" ? { category: n.id === null ? "none" : String(n.id) } : null;
    const inner = <><span className="block w-full truncate text-xs font-medium" translate={own ? "no" : undefined}>{name || "–"}</span>
      <span className="privacy-sensitive block w-full truncate text-xs text-muted-foreground tabular-nums">{money(n.amountCents, true)}{(side === "to" || width >= 500) && ` · ${pct((n.amountCents / total) * 100)}`}</span></>;
    const style = { top: p.top + (p.row - ROW) / 2, height: ROW, left: side === "from" ? BAR + 4 : right + BAR + 4, width: side === "from" ? middle - BAR - 8 : labels - 4 };
    const cls = "absolute flex flex-col justify-center rounded-md px-1 text-left";
    return params ? <button key={`${side}-${n.kind}-${n.id}-${n.name}`} type="button" title={name} style={style} className={cn(cls, "transition-colors hover:bg-accent/60")} onClick={() => onPick(params)}>{inner}</button>
      : <div key={`${side}-${n.kind}`} style={style} className={cls}>{inner}</div>;
  };
  return <div ref={ref} className="relative w-full" style={{ height }}>
    {width > 0 && <>
      <svg width={width} height={height} aria-hidden="true" className="absolute inset-0">
        {from.map((p, i) => <g key={i} fill={p.node.color}><path d={band(BAR, p.y, middle, p.mid, p.h)} opacity={0.18} /><rect x={0} y={p.y} width={BAR} height={p.h} rx={Math.min(3, p.h / 2)} /></g>)}
        {to.map((p, i) => <g key={i} fill={p.node.color}><path d={band(middle + BAR, p.mid, right, p.y, p.h)} opacity={0.28} /><rect x={right} y={p.y} width={BAR} height={p.h} rx={Math.min(3, p.h / 2)} /></g>)}
        <rect x={middle} y={midTop} width={BAR} height={FLOW_HEIGHT} rx={3} className="fill-foreground/70" />
      </svg>
      {from.map((p) => label(p, "from"))}{to.map((p) => label(p, "to"))}
    </>}
  </div>;
}

/** onPick gets the filter for the payments behind a name; the screen adds its period. */
export function CashFlowSection({ start, end, onPick }: { start: string; end: string; onPick: (params: Record<string, string>) => void }) {
  const { settings } = useData();
  const [data, setData] = useState<CashFlow | null>(null);
  useEffect(() => {
    let stale = false;
    api<CashFlow>(`/cashflow?${qs({ start, end })}`).then((d) => { if (!stale) setData(d); }, () => {});
    return () => { stale = true; };
  }, [start, end, settings.transaction_count]);
  if (!data || !data.totalCents) return null;
  const left = data.incomeCents - data.spendCents;
  return <Section title={<><Workflow className="size-4 shrink-0" />{t("Cash flow")}</>}
    description={<span className="privacy-sensitive">{t("{x} came in, {y} went out", { x: money(data.incomeCents, true), y: money(data.spendCents, true) })} · <span className={cn("font-medium", signClass(left))}>{moneySigned(left, true)}</span></span>}>
    <Flow data={data} onPick={onPick} />
  </Section>;
}
