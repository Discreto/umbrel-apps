/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.1.0", date: "2026-11-30", title: "Follow your packages",
    summary: "Add a tracking number and MyParcels follows the package for you, with PostNL, DHL and many other carriers through 17TRACK.",
    items: [
      "Add a package with its tracking number, a name and the shop. PostNL and DHL numbers are recognised.",
      "Packages are grouped: arriving today, needs attention, on the way, waiting for the first scan and delivered.",
      "Open a package to see every tracking update in order.",
      "Packages are checked automatically every few hours.",
      "When a package is delivered, confirm you received it and it moves to the archive.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "myparcels-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
