/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.4.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.3.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own flights and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "The flight data key and how flights are checked are for admins; notifications and reminders are set per person.",
    ],
  },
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
