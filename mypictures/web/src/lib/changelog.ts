/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.2.0", date: "2026-12-01", title: "Videos, and a new name",
    summary: "Add videos next to your photos. MyPictures is now MyGallery.",
    items: [
      "Videos: MP4, MOV and WebM up to 2 GB, uploaded in pieces (also through a Cloudflare tunnel), with a thumbnail, the length on the tile and a player that can seek; in share links too.",
      "MyPictures is now called MyGallery. Same app, address and data.",
    ],
  },
  {
    version: "0.1.1", date: "2026-12-01", title: "Small fixes",
    summary: "Tidier dialogs, breadcrumb and Portuguese texts.",
    items: [
      "Share links use your Public address when one is set, so they open from anywhere.",
      "Dialog titles keep their icon on the same line.",
      "The breadcrumb of a tag no longer repeats “Photos”.",
      "Dates in Settings and the activity log use Portuguese month names when Portuguese is chosen.",
      "A missing Portuguese text in Settings → Security is translated.",
    ],
  },
  {
    version: "0.1.0", date: "2026-12-01", title: "Your photos, on your Umbrel",
    summary: "Upload photos from the browser, find them by tag and year, and share them with people on this app or through a link.",
    items: [
      "Upload many photos at once; the originals are kept as they are and the date taken is read from the camera.",
      "Photos by month, with tags: every photo gets its year automatically, and you add your own to many at once.",
      "Filter by one or more tags, and see a photo full size with its details.",
      "Share with other people on this app (they see, but can't change), or make a link with an expiry, an optional password and downloads on or off.",
      "Português (Portugal) or English (UK); your own sign-in, people managed by the admin, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mypictures-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
