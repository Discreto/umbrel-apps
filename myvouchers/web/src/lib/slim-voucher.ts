/** What of a voucher is kept on a device, and when a copy is renewed or removed. */
export interface SlimVoucher {
  id: string; organisation: string; title: string; currency: string; amount: number | null; balance: number | null;
  expiresOn: string | null; codeFormat: string; codeHint: string; hasCode: boolean; hasPin: boolean; note: string; updatedAt: number;
}
/** With the code and PIN, as they are needed at the till. Offers, website, photos and files stay on the Umbrel. */
export interface SavedVoucher { voucher: SlimVoucher; code: string; pin: string }

export const slimVoucher = ({ id, organisation, title, currency, amount, balance, expiresOn, codeFormat, codeHint, hasCode, hasPin, note, updatedAt }: SlimVoucher): SlimVoucher =>
  ({ id, organisation, title, currency, amount, balance, expiresOn, codeFormat, codeHint, hasCode, hasPin, note, updatedAt });

/** What to do with a copy: "remove" when the voucher is used or gone, "keep" when nothing changed (its code isn't asked
 *  for again, as each time is logged as "Code shown"), else the new copy. Any other failure is thrown: the copy stays. */
export async function renewed<V extends SlimVoucher & { status: string }>(had: SavedVoucher, get: () => Promise<V>, reveal: () => Promise<{ code: string; pin: string }>): Promise<"remove" | "keep" | SavedVoucher> {
  let v: V;
  try { v = await get(); } catch (e) { if ((e as { status?: number }).status === 404) return "remove"; throw e; }
  if (v.status !== "active") return "remove";
  if (v.updatedAt === had.voucher.updatedAt) return "keep";
  return { voucher: slimVoucher(v), ...(await reveal()) };
}

/** Codes read at once while keeping everything: the Umbrel allows 60 in 10 minutes, and some stay free for the person. */
export const CODES_AT_ONCE = 40;
/** The copies for "keep all": one of every voucher in `list`. Unchanged ones are taken from `had`; only new and changed
 *  ones have their code read. When that stops (too many at once, the connection), what is done counts, an older copy
 *  stays, and `left` says how many are missing or old: the next time goes on from there. */
export async function keepAll<V extends SlimVoucher>(list: V[], had: SavedVoucher[], reveal: (v: V) => Promise<{ code: string; pin: string }>): Promise<{ all: { id: string; data: SavedVoucher }[]; left: number }> {
  const old = new Map(had.map((x) => [x.voucher.id, x])), all: { id: string; data: SavedVoucher }[] = [];
  let left = 0, read = 0, stopped = false;
  for (const v of list) {
    const was = old.get(v.id);
    let now = was?.voucher.updatedAt === v.updatedAt ? was : undefined;
    if (!now && !stopped && read < CODES_AT_ONCE) {
      try { now = { voucher: slimVoucher(v), ...(await reveal(v)) }; if (v.hasCode || v.hasPin) read++; } catch { stopped = true; }
    }
    if (!now) left++;
    if (now ?? was) all.push({ id: v.id, data: (now ?? was)! });
  }
  return { all, left };
}

/** Days left on a date, counted on the device's own day: the copy may be weeks old. null = no expiry date. */
export function daysLeftOn(expiresOn: string | null, now = new Date()): number | null {
  if (!expiresOn) return null;
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400e3);
}
