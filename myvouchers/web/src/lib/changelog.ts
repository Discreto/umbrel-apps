/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.0.0", date: "2026-12-15", title: "MyVouchers",
    summary: "Your gift cards and vouchers in one place, with reminders before they expire.",
    items: [
      "Keep each voucher's organisation, amount and balance, expiry date, code and PIN, and a link to the website where you use it or check its balance.",
      "Codes and PINs are stored encrypted and only shown when you press Show or Copy.",
      "Reminders on your phone (ntfy) before a voucher expires: 30, 7 and 1 day before, or the days you choose.",
      "Offers to use it on: give a voucher the organisation's offers page or news feed, and new offers appear on the voucher, with a notification, the price and whether it fits.",
      "Mark a voucher as used, or update what's left on it; used and expired vouchers move to their own list.",
    ],
  },
];
export const LATEST = RELEASES[0]!;
const SEEN_KEY = "myvouchers-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
