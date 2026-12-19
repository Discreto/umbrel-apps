/**
 * Gemini requests counted on this Umbrel (1.20.6). Google's API says nothing about the quota left, so the app counts
 * what it sends: every Gemini request, and the ones with Google Search (grounding), per day and per month. Google's
 * days and months run on Pacific Time (midnight in California), so the counts reset then: daily at midnight, monthly
 * on the 1st. Kept in the settings table, so a restart doesn't lose them [U-04].
 *
 * The owner sets the caps (by default 1,500 searches a day and 5,000 a month). Once one is reached, Google Search
 * through Gemini isn't asked until the count resets; the app's own web search runs instead. A request Google refused
 * with 429 isn't counted: it used no quota.
 */
import { z } from "zod";
import { getSetting, setSetting, tx, type DB } from "../db.js";

export const DEFAULT_CAPS = { groundedDay: 1500, groundedMonth: 5000 } as const;
export const capsSchema = z.object({
  groundedDay: z.number().int().min(0).max(1_000_000),
  groundedMonth: z.number().int().min(0).max(10_000_000),
}).strict();
export type Caps = z.infer<typeof capsSchema>;

interface Counts { day: string; month: string; all: { day: number; month: number }; grounded: { day: number; month: number } }
export interface Usage {
  all: { day: number; month: number };
  grounded: { day: number; month: number };
  caps: Caps;
  left: { day: number; month: number };
  /** when the counts reset (ISO times) */ resets: { day: string; month: string };
}

const PACIFIC = "America/Los_Angeles";
/** "2026-12-19" in Pacific Time. */
export const pacificDate = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: PACIFIC, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
/** Minutes Pacific Time is behind UTC at that moment (480 or 420). */
function pacificOffset(at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: PACIFIC, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return Math.round((at.getTime() - asUtc) / 60_000);
}
/** Midnight Pacific Time at the start of that Pacific date, as a Date. */
function pacificMidnight(y: number, m: number, d: number): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, 8));
  return new Date(Date.UTC(y, m - 1, d) + pacificOffset(guess) * 60_000);
}

const fresh = (now: Date): Counts => { const day = pacificDate(now); return { day, month: day.slice(0, 7), all: { day: 0, month: 0 }, grounded: { day: 0, month: 0 } }; };
/** The counts for now: yesterday's day count or last month's month count start again at 0. */
function current(db: DB, now: Date): Counts {
  const f = fresh(now);
  let c: Partial<Counts> = {};
  try { c = JSON.parse(getSetting(db, "gemini_usage")?.value ?? "{}") as Partial<Counts>; } catch { /* unreadable: start again */ }
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const sameMonth = c.month === f.month, sameDay = sameMonth && c.day === f.day;
  return { ...f,
    all: { day: sameDay ? n(c.all?.day) : 0, month: sameMonth ? n(c.all?.month) : 0 },
    grounded: { day: sameDay ? n(c.grounded?.day) : 0, month: sameMonth ? n(c.grounded?.month) : 0 } };
}

export function readCaps(db: DB): Caps {
  try { const v = capsSchema.safeParse(JSON.parse(getSetting(db, "gemini_caps")?.value ?? "null")); if (v.success) return v.data; } catch { /* the defaults */ }
  return { ...DEFAULT_CAPS };
}
export const saveCaps = (db: DB, caps: Caps) => setSetting(db, "gemini_caps", JSON.stringify(caps));

/** One Gemini request sent (and not refused with 429); grounded = with Google Search. */
export function countGemini(db: DB, grounded: boolean, now = new Date()): void {
  tx(db, () => {
    const c = current(db, now);
    c.all.day++; c.all.month++;
    if (grounded) { c.grounded.day++; c.grounded.month++; }
    setSetting(db, "gemini_usage", JSON.stringify(c));
  });
}

export function readUsage(db: DB, now = new Date()): Usage {
  const c = current(db, now), caps = readCaps(db);
  const [y, m, d] = c.day.split("-").map(Number) as [number, number, number];
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)), nextMonth = new Date(Date.UTC(y, m, 1));
  return {
    all: c.all, grounded: c.grounded, caps,
    left: { day: Math.max(0, caps.groundedDay - c.grounded.day), month: Math.max(0, caps.groundedMonth - c.grounded.month) },
    resets: {
      day: pacificMidnight(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate()).toISOString(),
      month: pacificMidnight(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 1).toISOString(),
    },
  };
}

/** Why Google Search through Gemini isn't asked now, or "" when it may be: a cap the owner set is reached. */
export function capReached(db: DB, now = new Date()): string {
  const u = readUsage(db, now);
  if (u.left.day <= 0) return `the daily limit you set (${u.caps.groundedDay.toLocaleString("en-GB")}) is reached; it resets at midnight Pacific Time`;
  if (u.left.month <= 0) return `the monthly limit you set (${u.caps.groundedMonth.toLocaleString("en-GB")}) is reached; it resets on the 1st`;
  return "";
}
