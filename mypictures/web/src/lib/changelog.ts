/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.7.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.6.1", date: "2026-12-03", title: "Folder names on Photos",
    summary: "See which folder each photo is in.",
    items: [
      "On Photos (all photos and videos), every photo in a folder shows that folder's name at the bottom of its tile; long names are shortened and shown in full when you point at them.",
    ],
  },
  {
    version: "0.6.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "People are managed in Settings → People, the same as in the other apps: approve requests, make someone admin, turn an account off, set a new password.",
    ],
  },
  {
    version: "0.5.2", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.5.1", date: "2026-12-02", title: "Tidier forms",
    summary: "Forms line up in every app.",
    items: [
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "0.5.0", date: "2026-12-02", title: "Crop, rotate and shared folders",
    summary: "Straighten and frame your photos, and share whole folders.",
    items: [
      "Crop and rotate photos: drag the frame or its corners, pick a shape (1:1, 4:3, 3:2, 16:9), turn left or right. The original is kept, and Undo edits brings it back.",
      "Share whole folders with people on the app: they see everything in the folder and its subfolders under Shared, including what you add later.",
      "Links to a folder: anyone with the link sees what's in the folder now, not just the photos it had when the link was made.",
    ],
  },
  {
    version: "0.4.0", date: "2026-12-02", title: "Zoom, details and dates",
    summary: "Look closer at your photos, see how they were taken, and fix their dates.",
    items: [
      "Zoom into photos: mouse wheel or pinch, double-click or double-tap, drag to move around, and + / − buttons.",
      "Details: camera, lens, exposure, ISO, where the photo was taken (with a map link), file type, size and resolution.",
      "Change the date and time of a photo or video with the pencil next to it.",
      "New address: mygallery.pinheiroferreira.com (a Public address on mypictures. moves over by itself; the old address keeps working, so links already sent still open).",
    ],
  },
  {
    version: "0.3.0", date: "2026-12-01", title: "Folders",
    summary: "Organise photos and videos in folders and subfolders instead of tags.",
    items: [
      "Folders instead of tags: folders and subfolders (up to 6 levels), each photo or video in one folder. Upload straight into a folder, or select items and choose Move.",
      "Your tags became folders (years excepted); a photo that had several tags went to the first one alphabetically.",
      "Filter by year with the chips above the photos. Folders are in the side panel and under Folders; deleting a folder never deletes photos: what was in it moves up a level.",
    ],
  },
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
