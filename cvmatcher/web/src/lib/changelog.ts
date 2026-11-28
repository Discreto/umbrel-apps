/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.0.0", date: "2026-11-28", title: "First version on your Umbrel",
    summary: "Score CVs against the criteria from a job posting, with quotes from the CV as evidence and a person signing off every decision.",
    items: [
      "Jobs with weighted criteria; the AI can suggest criteria from the job posting.",
      "Upload CVs as PDF, Word .docx or plain text. Each criterion is rated 0–4 with quotes copied from the CV, and quotes that aren't in the CV are ignored.",
      "A score from 0 to 100 calculated by the app, a confidence level, and warnings when a CV seems to contain instructions aimed at the AI.",
      "A required human sign-off: you choose the decision and final score, and your name is recorded.",
      "The same look as MyFinances and StreamScout: icon rail, jobs sidebar, light and dark mode.",
      "Old CVs are deleted after the number of days you choose; export everything or delete everything from Settings.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "cvmatcher-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
