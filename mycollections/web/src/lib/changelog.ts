/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.1.1", date: "2026-12-01", title: "Small fixes",
    summary: "Tidier dialogs and Portuguese texts.",
    items: [
      "Dialog titles keep their icon on the same line.",
      "Dates in Settings and the activity log use Portuguese month names when Portuguese is chosen.",
      "A missing Portuguese text in Settings → Security is translated.",
    ],
  },
  {
    version: "0.1.0", date: "2026-12-01", title: "Your collections, with photos",
    summary: "A catalogue for your pins, lanyards, coins and anything else you collect, with photos, details, a wishlist and AI descriptions.",
    items: [
      "Collections shown as covers of their latest items; inside, items as photo cards or a list, with search, tags and order.",
      "Each item: photos (the first is the cover), description, tags, when and how you got it, price, condition and where it's kept.",
      "“Suggest from the photo”: an AI describes the item. Ollama on your Umbrel by default, so photos stay home; Claude if you prefer.",
      "Wishlist of what you're still looking for, and statistics per collection and year.",
      "Português (Portugal) or English (UK); your own sign-in, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mycollections-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
