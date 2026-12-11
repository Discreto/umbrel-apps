/** MyCollections' data on the client: types, API calls, and photo shrinking before upload. */
import { api, request } from "./api";

export interface Collection { id: string; name: string; description: string; owned: number; wished: number; spentCents: number; covers: string[] }
export interface Item {
  id: string; collectionId: string; name: string; category: string; quantity: number; description: string; acquiredOn: string; how: string;
  priceCents: number | null; condition: string; keptAt: string; notes: string; wishlist: boolean; photos: string[]; createdAt: number; updatedAt: number;
  rarity: string; valueCents: number | null; extra: Record<string, string>; aiReport: string;
  collectionName?: string;
}
/** A collection's own field (e.g. "Country"); its values are in Item.extra under its id. */
export interface FieldDef { id: string; name: string }
export interface CollectionInfo { id: string; name: string; description: string; fields: FieldDef[]; columns: string[] }
/** A confidence level and its reason: fixed English texts with values, translated on the page. */
export interface Rating { level: string; why: string; parts?: { k: string; v?: Record<string, string | number> }[] }
/** What the AI suggests for an item; nothing is kept until you use it. */
export interface Suggestion {
  name: string; category: string; country: string; region: string; descriptionEn: string; descriptionPt: string;
  rarity: string; valueLowCents: number | null; valueHighCents: number | null; condition: string; confidence: string;
  /** the whole report (markdown as plain text) */
  report: string;
  /** the research's three confidence ratings (high, medium, low, unverified) with their reasons */
  research?: { searched: boolean; visual: Rating; historical: Rating; provenance: Rating; sources: number; verified: number };
}
export const HOW = [["", "—"], ["bought", "Bought"], ["gift", "Gift"], ["traded", "Traded"], ["found", "Found"], ["made", "Made"], ["other", "Other"]] as const;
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
export const labelOf = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1] ?? "";
/** The columns any collection's table can show (name and photo always show), with their headings. */
export const BUILTIN_COLUMNS: [string, string][] = [["category", "Category"], ["quantity", "Quantity"], ["condition", "Condition"], ["rarity", "Rarity"],
  ["acquiredOn", "Got it"], ["how", "How"], ["price", "Price"], ["value", "Estimated value"], ["keptAt", "Kept where"], ["description", "Description"], ["notes", "Notes"]];
/** Money columns line up on the right. */
export const NUMERIC_COLUMNS = new Set(["quantity", "price", "value"]);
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
