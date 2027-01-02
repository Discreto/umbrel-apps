/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.7.2", date: "2027-01-02", title: "Vouchers without internet",
    summary: "Keep a voucher on your phone and use it in a shop without a connection.",
    items: [
      "Open a voucher and press Keep on this device: its code, PIN and barcode then work without internet. You choose which vouchers; photos and files are not included.",
      "Keep all your vouchers on a device at once in Settings → General → Without internet. New ones are added by themselves, and used ones go away.",
      "Without a connection, open MyVouchers and choose Open saved vouchers. They open without signing in. Marking a voucher as used or signing out removes it from the device.",
      "The start screen starts with your figures: the big banner of the voucher that expires first is gone.",
    ],
  },
  {
    version: "1.6.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "The start screen opens with the voucher that expires first, then the total value and how many expire soon.",
      "The menu is at the top, and on a phone at the bottom with a + to add something. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "1.5.1", date: "2026-12-27", title: "Organisations by expiry date",
    summary: "When grouped by organisation, put the organisation whose voucher expires first at the top.",
    items: ["By organisation, you can now order the organisations by expiry date (the voucher that expires first leads) instead of A–Z; the archive by most recent. Remembered in this browser.", "Install MyVouchers on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon."],
  },
  {
    version: "1.4.0", date: "2026-12-16", title: "See it first, then Edit",
    summary: "A voucher shows what's on it; Edit changes it.",
    items: [
      "The voucher page no longer has a balance field or reminder and file buttons: the balance left, reminders, photos and files and Delete are under Edit.",
      "In Edit you can now remove photos and files already saved; nothing changes until you save.",
    ],
  },
  {
    version: "1.3.1", date: "2026-12-16", title: "By organisation",
    summary: "Group your vouchers by organisation, with the total available at each one.",
    items: ["Group your vouchers by organisation, with the total available at each one.", "Organisations can be collapsed, one by one or all at once."],
  },
  {
    version: "1.2.0", date: "2026-12-16", title: "Photos and barcodes",
    summary: "Keep photos and PDFs with each voucher, and show any code as a QR code or barcode at the till.",
    items: [
      "Keep photos of the card, its QR code or the voucher e-mail with each voucher, stored encrypted.",
      "Any code can be shown as a QR code or a barcode, also one you typed, big and on white, at the till.",
      "Photos taken with the phone are made smaller before they're sent, which also removes their location data.",
    ],
  },
  {
    version: "1.1.0", date: "2026-12-15", title: "Scan, logos and your own organisations",
    summary: "Scan a voucher's code, see each organisation's logo, and add any organisation.",
    items: [
      "Scan a voucher's barcode or QR code with the camera, or from a photo; the picture stays on your device.",
      "Each organisation shows its own logo, taken from its website by your Umbrel.",
      "Pick an organisation from a list with your own organisations and suggestions, or add a new one by typing its name.",
      "The offers feed or page is filled in for you when MyVouchers knows it, or found on the organisation's website.",
    ],
  },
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
