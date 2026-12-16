/**
 * Vouchers in the database. The code and PIN are what a shop accepts as payment, so they are stored encrypted
 * (AES-256-GCM, key derived from the app secret, the voucher id and field name as associated data, so a
 * ciphertext can't be moved to another voucher or field) [A04-2]. Lists carry only the code's last 4 characters.
 */
import type { DB } from "../db.js";
import { decrypt, encrypt } from "../security/crypto.js";

export interface VoucherRow {
  id: string; owner_id: string; organisation: string; title: string; website: string; currency: string;
  amount: number | null; balance: number | null; expires_on: string | null;
  code_enc: string; code_hint: string; code_format: string; pin_enc: string; note: string;
  status: "active" | "used"; used_at: number | null; remind: number;
  offers_url: string; offers_keywords: string; offers_checked_at: number | null; offers_error: string;
  created_at: number; updated_at: number;
}

const aad = (id: string, field: "code" | "pin") => `voucher:${id}:${field}`;
export const sealCode = (key: Buffer, id: string, field: "code" | "pin", value: string) => (value ? encrypt(key, value, aad(id, field)) : "");
/** Barcode types the app can draw again (zxing's writable formats); a scanned type that isn't one is left out. */
export const CODE_FORMATS = ["QRCode", "Code128", "EAN13", "EAN8", "UPCA", "UPCE", "Code39", "Code93", "Codabar", "ITF", "PDF417", "AztecCode", "DataMatrix"] as const;
export function openCode(key: Buffer, id: string, field: "code" | "pin", blob: string): string {
  if (!blob) return "";
  try { return decrypt(key, blob, aad(id, field)); } catch { return ""; }
}
/** "…1234" for the list; nothing for very short codes (they would be shown whole). */
export const codeHint = (code: string) => (code.length >= 8 ? code.slice(-4) : "");

/** Whole days from today (local date) to a YYYY-MM-DD date; negative when it has passed. */
export function daysLeft(expires: string | null, now = new Date()): number | null {
  if (!expires) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = expires.split("-").map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - today) / 86_400_000);
}
export const isExpired = (v: Pick<VoucherRow, "expires_on">, now = new Date()) => (daysLeft(v.expires_on, now) ?? 0) < 0;

/** What the browser sees: never the code or PIN themselves. */
export function view(v: VoucherRow, now = new Date()) {
  return {
    id: v.id, organisation: v.organisation, title: v.title, website: v.website, currency: v.currency,
    amount: v.amount, balance: v.balance, expiresOn: v.expires_on, daysLeft: daysLeft(v.expires_on, now),
    hasCode: !!v.code_enc, codeHint: v.code_hint, codeFormat: v.code_enc ? v.code_format : "", hasPin: !!v.pin_enc, note: v.note,
    status: v.status, usedAt: v.used_at, expired: isExpired(v, now), remind: !!v.remind,
    offersUrl: v.offers_url, offersKeywords: v.offers_keywords, offersCheckedAt: v.offers_checked_at, offersError: v.offers_error,
    createdAt: v.created_at, updatedAt: v.updated_at,
  };
}
export type VoucherView = ReturnType<typeof view>;

export function loadOwned(db: DB, owner: string, id: string): VoucherRow | undefined {
  return db.prepare("SELECT * FROM vouchers WHERE id = ? AND owner_id = ?").get(id, owner) as VoucherRow | undefined;
}

/** "€ 50.00" / "50,00 €" in the person's language (notifications). */
export function money(cents: number | null, currency: string, lang: "en" | "pt"): string {
  if (cents === null) return "";
  try { return new Intl.NumberFormat(lang === "pt" ? "pt-PT" : "en-GB", { style: "currency", currency }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
}
