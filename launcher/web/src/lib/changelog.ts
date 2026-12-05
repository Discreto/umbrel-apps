/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.6.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.5.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own links and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "Adding installed Umbrel apps automatically is set per person.",
    ],
  },
  {
    version: "0.4.4", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.4.3", date: "2026-12-02", title: "Tidier forms",
    summary: "Forms line up in every app.",
    items: [
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "0.4.2", date: "2026-12-02", title: "MyGallery's new address",
    summary: "The MyGallery tile opens mygallery.",
    items: [
      "MyGallery has its own address now (mygallery.…): your tile moves there by itself.",
    ],
  },
  {
    version: "0.4.1", date: "2026-12-01", title: "MyGallery",
    summary: "The MyPictures tile follows the app's new name.",
    items: [
      "MyPictures is now MyGallery (photos and videos): its tile is renamed by itself, unless you gave it your own name.",
    ],
  },
  {
    version: "0.4.0", date: "2026-12-01", title: "Your apps, added by themselves",
    summary: "New apps and Umbrel show up as tiles without you adding them.",
    items: [
      "Your apps appear by themselves: this store's apps and your Umbrel home screen are added as tiles, each once. A tile you remove stays removed.",
      "“More apps” offers what's still missing, Home Assistant and File Browser included, one by one or all at once.",
      "Settings → Your apps switches automatic adding off.",
    ],
  },
  {
    version: "0.3.0", date: "2026-12-01", title: "Three new apps",
    summary: "MyCollections, MyPictures and MyFlights join the one-click list.",
    items: [
      "MyCollections, MyPictures and MyFlights can be added with one click, with their own icons.",
      "The tiles of the store's apps get their description in the language you use.",
      "Dialog titles keep their icon on the same line; dates use Portuguese month names in Portuguese.",
    ],
  },
  {
    version: "0.2.0", date: "2026-12-01", title: "Portuguese",
    summary: "Launcher now speaks Portuguese (Portugal) as well as English.",
    items: [
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "0.1.0", date: "2026-11-30", title: "All your apps in one place",
    summary: "A tile for each of your apps that opens its own address, so they work from anywhere, also when Umbrel's own links don't.",
    items: [
      "Add your apps with one click (MyFinances, StreamScout, CV Matcher, MyParcels), or any other address.",
      "Rename, reorder and remove tiles.",
      "Open it at its own address (e.g. apps.yourdomain.com) from your phone or any computer.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "launcher-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
