/** Vouchers as the API sends them, the calls, and how amounts and expiry dates are shown. */
import { api, request } from "./api";
import { locale, plural, t } from "./i18n";

export interface VoucherFile { id: string; type: string; name: string; size: number; createdAt: number }
export interface Offer { title: string; url: string; price: number | null; foundAt: number }
export interface Voucher {
  id: string; organisation: string; title: string; website: string; currency: string;
  amount: number | null; balance: number | null; expiresOn: string | null; daysLeft: number | null;
  hasCode: boolean; codeHint: string; codeFormat: string; hasPin: boolean; note: string;
  status: "active" | "used"; usedAt: number | null; expired: boolean; remind: boolean;
  offersUrl: string; offersKeywords: string; offersCheckedAt: number | null; offersError: string;
  createdAt: number; updatedAt: number;
  offers?: { items: Offer[]; watching: number };
  files?: VoucherFile[];
}

export const fileUrl = (voucherId: string, fileId: string) => `/api/vouchers/${encodeURIComponent(voucherId)}/files/${encodeURIComponent(fileId)}`;
export const isImage = (f: Pick<VoucherFile, "type">) => f.type.startsWith("image/");

/** Phone photos are made smaller before they leave the device (at most 2400 px, JPEG), which also drops their
 *  metadata (place, camera). Small images, such as a screenshot of a QR code, and PDFs are sent as they are, so a
 *  code stays sharp. */
export async function prepareFile(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return file; } // the server decides whether it's allowed
  const big = Math.max(bmp.width, bmp.height);
  if (big <= 2400 && file.size <= 3_000_000) { bmp.close(); return file; }
  const scale = Math.min(1, 2400 / big);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return await new Promise<Blob>((done) => canvas.toBlob((b) => done(b ?? file), "image/jpeg", 0.9));
}

/** Adds a photo or PDF to a voucher (encrypted on the Umbrel). */
export async function uploadFile(voucherId: string, file: File): Promise<VoucherFile> {
  const body = await prepareFile(file);
  const name = body === file ? file.name : file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg";
  const res = await request("POST", `/api/vouchers/${encodeURIComponent(voucherId)}/files?name=${encodeURIComponent(name.slice(0, 120))}`, undefined,
    { headers: { "content-type": "application/octet-stream" }, rawBody: body });
  return ((await res.json()) as { file: VoucherFile }).file;
}


export const listVouchers = (scope: "active" | "archive") => api<{ vouchers: Voucher[] }>("GET", `/api/vouchers?scope=${scope}`).then((r) => r.vouchers);
export const getVoucher = (id: string) => api<{ voucher: Voucher }>("GET", `/api/vouchers/${encodeURIComponent(id)}`).then((r) => r.voucher);
/** Lists and the side panel reload when a voucher changes anywhere. */
export const vouchersChanged = () => window.dispatchEvent(new Event("vouchers-changed"));

/** "€50.00" / "50,00 €" in the app's language; "" without an amount. */
export function money(cents: number | null | undefined, currency: string): string {
  if (cents === null || cents === undefined) return "";
  try { return new Intl.NumberFormat(locale(), { style: "currency", currency }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
}
/** What's left on it (the balance, or the full amount when no balance was given). */
export const valueOf = (v: Pick<Voucher, "balance" | "amount">) => v.balance ?? v.amount;

export type Tone = "neutral" | "positive" | "warning" | "negative";
export const TONE: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  positive: "bg-positive/10 text-positive",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  negative: "bg-negative/10 text-negative",
};

/** The pill on a voucher: used, expired, expires today / in n days, or valid until a date. */
export function expiryOf(v: Pick<Voucher, "status" | "expired" | "daysLeft">): { label: string; tone: Tone } {
  if (v.status === "used") return { label: t("Used"), tone: "neutral" };
  if (v.expired) return { label: t("Expired"), tone: "negative" };
  const d = v.daysLeft;
  if (d === null) return { label: t("No expiry date"), tone: "positive" };
  if (d === 0) return { label: t("Expires today"), tone: "negative" };
  if (d === 1) return { label: t("Expires tomorrow"), tone: "negative" };
  if (d <= 60) return { label: plural(d, "{n} day left", "{n} days left"), tone: d <= 7 ? "negative" : d <= 30 ? "warning" : "positive" };
  return { label: t("Valid"), tone: "positive" };
}

/** Euros typed as "12,50" or "12.50" → cents; "" → null; NaN when it isn't an amount. */
export function parseMoney(s: string): number | null {
  const v = s.trim().replace(/\s|€/g, "");
  if (!v) return null;
  const norm = /,\d{1,2}$/.test(v) ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(norm)) return NaN;
  return Math.round(Number(norm) * 100);
}
/** cents → "12.50" (or "12,50" in Portuguese) for an input. */
export const moneyInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", locale() === "pt-PT" ? "," : "."));

/** An organisation for the picker: the person's own (from their vouchers) and the ones MyVouchers knows. */
export interface Organisation { name: string; website: string; offersUrl: string; logo: string | null; mine: boolean }
export const listOrganisations = () => api<{ organisations: Organisation[] }>("GET", "/api/organisations").then((r) => r.organisations);
/** Looks on a website (from the Umbrel) for its offers feed or page. */
export const discoverOffers = (website: string) => api<{ offersUrl: string; kind: "feed" | "page" | null }>("POST", "/api/organisations/discover", { website });

/** The host whose logo is shown for a website ("www.ikea.com"), or null. */
export function logoHost(website: string | null | undefined): string | null {
  if (!website) return null;
  try { const u = new URL(website); return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.toLowerCase() : null; } catch { return null; }
}
