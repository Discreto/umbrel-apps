/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.2.2", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.2.1", date: "2026-12-02", title: "Tidier forms",
    summary: "Forms line up in every app.",
    items: [
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "0.2.0", date: "2026-12-02", title: "A real map",
    summary: "Your route on OpenStreetMap.",
    items: [
      "The route is drawn on a real map (OpenStreetMap), with the estimated position while in the air. Your Umbrel fetches and keeps the map pieces, so your browser only talks to MyFlights.",
    ],
  },
  {
    version: "0.1.0", date: "2026-12-01", title: "Your flights, with delays and gate changes",
    summary: "Add your flights and get told about delays, cancellations and gate changes on your phone.",
    items: [
      "Add a flight by its number and date (AeroDataBox, with your free RapidAPI key), from a booking PDF or e-mail text, or by hand.",
      "Upcoming and past flights with times at each airport, terminal, gate, check-in desks and baggage belt.",
      "Checked automatically, more often as departure nears; every change is kept in the flight's timeline.",
      "Notifications with ntfy: delays, cancellations, diversions, gate changes and a reminder the day before.",
      "The route on a map, with the estimated position while in the air.",
      "Português (Portugal) or English (UK); your own sign-in, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "myflights-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
