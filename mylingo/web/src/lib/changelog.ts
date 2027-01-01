/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.0.0", date: "2026-12-30", title: "Learn a language by talking",
    summary: "Practise Dutch, or another language, in conversations with an AI that corrects you as you go.",
    items: [
      "Eighteen roleplays, from the bakery to the town hall, each with three goals, plus free conversation and roleplays you make yourself.",
      "Every message you send is checked: see the better sentence and why, in English or Portuguese.",
      "Speak instead of typing, and hear every answer read aloud, slower if you like.",
      "Press any word to see what it means and save it. Saved words come back for review just before you forget them.",
      "Finish a conversation to see what went well and what to work on.",
      "A daily goal, a streak and milestones keep you going.",
      "Choose the AI: Gemini or Claude with your own key, or Ollama on your Umbrel.",
    ],
  },
];
export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mylingo-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
