/** MyParcels building blocks: status names and colours, the status chip, dates, and the package type. */
import { useState } from "react";
import { Package } from "lucide-react";
import { locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface Parcel {
  id: string; number: string; name: string; shop: string; postcode: string; carrier: string; carrierCustom: string; trackUrl: string; logo: string; status: string; subStatus: string;
  group: "today" | "problem" | "waiting" | "transit" | "delivered" | "archived";
  latest: { at: number | null; text: string; place: string } | null;
  etaFrom: number | null; etaTo: number | null; eventCount: number; error: string; trackNote: string;
  createdAt: number; checkedAt: number | null; deliveredAt: number | null; receivedAt: number | null;
}

const STATUS: Record<string, [string, string]> = {
  pending: ["Not checked yet", "muted"],
  NotFound: ["Waiting for the first scan", "muted"],
  InfoReceived: ["Announced by the shop", "info"],
  InTransit: ["On the way", "info"],
  AvailableForPickup: ["Ready to pick up", "warn"],
  OutForDelivery: ["Out for delivery", "good"],
  DeliveryFailure: ["Delivery failed", "bad"],
  Delivered: ["Delivered", "good"],
  Exception: ["Problem", "bad"],
  Expired: ["No updates for a long time", "bad"],
};
const TONE: Record<string, string> = {
  muted: "bg-muted text-muted-foreground",
  info: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  warn: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  good: "bg-positive/10 text-positive",
  bad: "bg-negative/10 text-negative",
};
const EDGE: Record<string, string> = { muted: "border-t-border", info: "border-t-blue-500", warn: "border-t-amber-400", good: "border-t-positive", bad: "border-t-negative" };

export const statusLabel = (s: string) => STATUS[s]?.[0] ?? s;
export const statusTone = (s: string) => STATUS[s]?.[1] ?? "muted";
export const statusEdge = (s: string) => EDGE[statusTone(s)]!;

export function StatusChip({ status, className }: { status: string; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[statusTone(status)], className)}>{statusLabel(status)}</span>;
}

/** The carrier's logo (its own website icon, fetched once by the Umbrel); initials or a box when there's none. */
export function CarrierLogo({ carrier, logo, className }: { carrier: string; logo: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = cn("inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white", className);
  if (logo && !failed) return <span className={box} title={carrier}>
    <img src={`/api/carrier-logo/${encodeURIComponent(logo)}`} alt="" loading="lazy" className="size-[70%] object-contain" onError={() => setFailed(true)} /></span>;
  const initials = carrier.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return <span className={cn(box, "bg-muted text-xs font-semibold text-muted-foreground")} title={carrier || "Carrier not known yet"}>
    {initials || <Package className="size-4" />}</span>;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** "Today 14:05", "Yesterday 09:12", "Mon 2 Dec 16:40". */
export function when(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
  const t = d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  if (sameDay(d, now)) return `Today ${t}`;
  if (sameDay(d, y)) return `Yesterday ${t}`;
  return `${d.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" })} ${t}`;
}
/** Expected delivery: "Today", "Tue 3 Dec" or "3 – 5 Dec". */
export function eta(from: number | null, to: number | null): string {
  if (!from && !to) return "";
  const day = (ts: number) => sameDay(new Date(ts), new Date()) ? "Today" : new Date(ts).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" });
  if (from && to && new Date(from).toDateString() !== new Date(to).toDateString()) return `${day(from)} – ${day(to)}`;
  return day((to ?? from)!);
}

/** Carriers to pick from when the tracking service doesn't name one (any other name can be typed). */
export const CARRIERS = ["PostNL", "DHL", "DHL Express", "DPD", "GLS", "UPS", "FedEx", "Amazon", "Budbee", "bpost", "CTT", "Royal Mail", "Deutsche Post", "Cainiao"];
