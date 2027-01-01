/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.0.0", date: "2027-01-01", title: "One place for your keys",
    summary: "Add each API key once. Your apps offer the services that have a key here.",
    items: [
      "Keys for 14 services, from Gemini and Claude to RapidAPI and TMDB, with a link to where you get each one.",
      "Keys you already saved in an app show up here. Use one, and every app that can use it has it.",
      "Choose for each key which apps may use it.",
      "Your apps keep working when MyKeys is off.",
    ],
  },
];
export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mykeys-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
