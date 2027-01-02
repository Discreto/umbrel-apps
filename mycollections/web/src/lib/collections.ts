/** MyCollections' data on the client: types, API calls, and photo shrinking before upload. */
import type { SpecKey } from "./specs";
import { api, request } from "./api";

/** Google's 429 on a search (1.25.1), tidied by the server. */
export interface GoogleRefusal { at: number; model: string; kind: "minute" | "daily" | "blocked"; reason?: "zero" | "spend" | "month" | "tier"; http: number; status: string; quota: string; limit: string; retryAfterS: number | null; message: string; body: string }
export interface Collection { id: string; name: string; description: string; /** "" = by its name (kinds.ts) */ kind: string; owned: number; wished: number; spentCents: number; covers: string[] }
export interface Item {
  id: string; collectionId: string; name: string; category: string; /** e.g. "Football clubs" (1.30.0) */ area: string; quantity: number; description: string; acquiredOn: string; how: string;
  priceCents: number | null; condition: string; keptAt: string; notes: string; wishlist: boolean; photos: string[]; createdAt: number; updatedAt: number;
  rarity: string; valueCents: number | null; extra: Record<string, string>; aiReport: string;
  year: string; maker: string; series: string; /** its number in the series (1.28.0) */ seriesNo: number | null; catalogueRef: string; catalogueUrl: string;
  /** 1.8.0 */ country: string; specs: Partial<Record<SpecKey, string>>;
  collectionName?: string;
}
/** What a catalogue says about a series (1.28.0); `maker` and `series` as seriesKey gives them. */
export interface SeriesInfo { maker: string; series: string; total: number | null; /** null = by the kind of collection */ numbered: boolean | null; ref: string; size: string; date: string; weight: string; closure: string; printer: string; packer: string; logo: string; colour: string }
/** A collection's own field (e.g. "Country"); its values are in Item.extra under its id. */
export interface FieldDef { id: string; name: string }
export interface CollectionInfo { id: string; name: string; description: string; kind: string; fields: FieldDef[]; columns: string[] }
/** A confidence level and its reason: fixed English texts with values, translated on the page. */
export interface Rating { level: string; why: string; parts?: { k: string; v?: Record<string, string | number> }[] }
/** What the AI suggests for an item; nothing is kept until you use it. */
export interface Suggestion {
  name: string; category: string; country: string; place: string;
  year: string; maker: string; series: string; catalogueRef: string; catalogueUrl: string;
  rarity: string; valueLowCents: number | null; valueHighCents: number | null; valueAvgCents?: number | null; condition: string;
  inscriptions: string[];
  /** 1.19.1: what the photo shows, for the specifications (British English) */
  specs?: { material: string; colours: string; hardware: string; attachment: string };
  /** which websites each detail came from ("photo": a year printed on the item) */
  from: Partial<Record<"year" | "maker" | "series" | "catalogue" | "rarity" | "value", string[]>>;
  similar: { title: string; url: string; /** 1.27.0: its picture beside your photo */ match?: "same" | "alike" | "variant" | "different"; thumb?: string }[];
  /** the whole report (markdown as plain text) */
  report: string;
  /** the research's three confidence ratings (high, medium, low, unverified) with their reasons */
  research?: { searched: boolean; visual: Rating; historical: Rating; provenance: Rating; sources: number; verified: number; geminiLeft?: { refused?: number; day: number; month: number; capDay: number; capMonth: number }; /** 1.25.0: Google was paused in this run; when it can be searched again (ms) */ retryAt?: number; /** 1.25.1: what Google answered when it refused the search */ refusal?: GoogleRefusal };
}
export const HOW = [["", "—"], ["bought", "Bought"], ["gift", "Gift"], ["traded", "Traded"], ["found", "Found"], ["made", "Made"], ["event", "Event / giveaway"], ["other", "Other"]] as const;
/** What each condition and rarity means, shown under the choice (1.8.0). */
export const CONDITION_HELP: Record<string, string> = {
  new: "Unopened in its original packaging or backing card.", mint: "Unpackaged, but unused and flawless.",
  "very good": "Lightly handled: sharp print and colours, hardly any signs of age.", good: "Normal wear: minor creases, light scratches or slight fading; complete.",
  fair: "Heavy wear: clear fading, creasing or tarnish; still complete.", poor: "Damaged or incomplete: torn, broken clasp or pin, or unreadable details.",
};
export const RARITY_HELP: Record<string, string> = {
  common: "Mass-produced: widely available and easy to find.", uncommon: "Moderate production, or limited to a region, promotion or event.",
  rare: "Low production run, or a vintage item seldom seen for sale.", "very rare": "Scarce, or a limited edition that rarely comes up for sale.",
  "extremely rare": "Only a handful known: a prototype or museum-grade piece.", unknown: "Not enough production or market data to tell.",
};
export { SPEC_FIELDS, specInPortuguese, specsFor, type SpecKey } from "./specs";
export const CONDITION = [["", "—"], ["new", "New"], ["mint", "Mint"], ["very good", "Very good"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]] as const;
export const RARITY = [["", "—"], ["common", "Common"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["very rare", "Very rare"], ["extremely rare", "Extremely rare"], ["unknown", "Unknown"]] as const;
/** Ratings from before the owner's scale (kept on the items that have them). */
export const OLD_RARITY = [["scarce", "Scarce"], ["unique", "Unique"]] as const;
/**
 * Items grouped for the photo grid: by the month (or year) you got them when ordered by that date, and not at
 * all otherwise. Grouping "newest first" by the day an item was added put everything under the month it was
 * typed in, whatever date the item itself has.
 */
export function groupItems(items: Item[], sort: string, monthLabel: (ym: string) => string, noDate: string): { label: string; items: Item[] }[] {
  if (sort !== "acquired") return [{ label: "", items }];
  const out: { label: string; items: Item[] }[] = [];
  for (const i of items) {
    const k = i.acquiredOn ? i.acquiredOn.slice(0, 7) : "";
    const label = !k ? noDate : k.length === 4 ? k : monthLabel(k);
    const last = out.at(-1);
    if (last && last.label === label) last.items.push(i); else out.push({ label, items: [i] });
  }
  return out;
}
export { makerAlbums, seriesGroups, seriesKey, type MakerAlbum, type SeriesGroup } from "./series";
export const labelOf = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1] ?? "";
/** The columns any collection's table can show (name and photo always show), with their headings. */
export const BUILTIN_COLUMNS: [string, string][] = [["category", "Category"], ["area", "Area"], ["quantity", "Quantity"],
  ["country", "Country"], ["year", "Year"], ["maker", "Maker"], ["series", "Series"], ["catalogue", "Catalogue ref."],
  ["condition", "Condition"], ["rarity", "Rarity"], ["value", "Estimated value"],
  ["acquiredOn", "Got it"], ["how", "How"], ["price", "Price"], ["keptAt", "Kept where"], ["notes", "Notes"]];
/**
 * The topics an item's details are grouped under, in this order: in the item form (each under its heading), the
 * list's columns (a heading row over each topic's columns) and the Columns dialog. A collection's own fields are
 * "Your fields".
 */
export const GROUPS: { id: string; title: string; columns: string[] }[] = [
  { id: "what", title: "What it is", columns: ["category", "area", "quantity"] },
  { id: "origin", title: "Origin", columns: ["country", "year", "maker", "series", "catalogue"] },
  { id: "state", title: "Condition and value", columns: ["condition", "rarity", "value"] },
  { id: "got", title: "How you got it", columns: ["acquiredOn", "how", "price"] },
  { id: "own", title: "Your fields", columns: [] },
  { id: "kept", title: "Storage and notes", columns: ["keptAt", "notes"] },
];
export const groupOf = (key: string) => (key.startsWith("f:") ? "own" : GROUPS.find((g) => g.columns.includes(key))?.id ?? "what");
const groupIndex = (key: string) => GROUPS.findIndex((g) => g.id === groupOf(key));
/** The shown columns, topic by topic; within a topic in the order chosen. */
export const groupedColumns = (columns: string[]) => columns.map((k, i) => ({ k, i })).sort((a, b) => groupIndex(a.k) - groupIndex(b.k) || a.i - b.i).map((x) => x.k);
/** Numbers line up on the right. */
export const NUMERIC_COLUMNS = new Set(["quantity", "price", "value"]);
/** Short values that never wrap (dates, years, catalogue numbers). */
export const NOWRAP_COLUMNS = new Set(["quantity", "price", "value", "acquiredOn", "year", "catalogue", "condition", "rarity", "how"]);
/** A link the page may open: http(s) only. */
export const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } };
export const photoUrl = (id: string) => `/api/photos/${encodeURIComponent(id)}`;

/** Tell the panel and other screens that collections changed. */
export const collectionsChanged = () => window.dispatchEvent(new Event("collections-changed"));

export const listCollections = () => api<{ collections: Collection[] }>("GET", "/api/collections").then((r) => r.collections);

/**
 * Photos are made smaller in the browser before they go up (at most 2,000 pixels on the long side, JPEG):
 * quicker uploads, less space on the Umbrel, and camera metadata (GPS) is not kept. A small photo goes as is.
 */
export async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Only JPEG, PNG and WebP photos can be added.");
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("This photo can't be read.");
  const max = 2000, scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 1_500_000 && file.type !== "image/jpeg") { bmp.close(); return file; }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("This photo can't be read."))), "image/jpeg", 0.86));
}

/** A logo made small in the browser (192 pixels, on white), as base64 JPEG (1.28.0). */
export async function logoFrom(file: File): Promise<string> {
  const bmp = /^image\/(jpeg|png|webp)$/.test(file.type) ? await createImageBitmap(file).catch(() => null) : null;
  if (!bmp) throw new Error("This photo can't be read.");
  const scale = Math.min(1, 192 / Math.max(bmp.width, bmp.height)), canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.88).split(",")[1]!;
}
export async function uploadPhoto(itemId: string, file: File): Promise<string> {
  const blob = await shrink(file);
  const res = await request("POST", `/api/items/${encodeURIComponent(itemId)}/photos`, undefined, { headers: { "content-type": blob.type || "image/jpeg" }, rawBody: blob });
  return ((await res.json()) as { id: string }).id;
}

export const euros = (cents: number | null | undefined) => (cents === null || cents === undefined ? "" : `€ ${(cents / 100).toLocaleString("nl-NL", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
/** "12,50" or "12.50" → 1250; "" → null. */
export function centsFrom(text: string): number | null | "bad" {
  const t = text.trim().replace(/^€\s*/, "");
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return "bad";
  return Math.round(n * 100);
}
export const centsText = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2).replace(".", ","));
