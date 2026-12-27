/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.9.3", date: "2026-12-27", title: "Favourites, archive, trash and a new look",
    summary: "More of a photo library: favourites, an archive, a trash you can restore from, \"On this day\" and search. And the same look as MyTrips.",
    items: [
      "Tap the heart on a photo to make it a favourite, also on photos shared with you. Favourites, Archive and Trash are in the side panel.",
      "Archive takes photos off the timeline; they stay in their folders and shares.",
      "Delete now moves things to the trash. Only you see them there; restore them within 30 days, or they are deleted for good.",
      "Photos shows \"On this day\": what you took on this day in earlier years.",
      "Search your photos by name, caption, tag or folder.",
      "Fixed: an edited photo could lose its edit after the app restarted.",
      "After an update, the app loads the new version on its own the next time you open it.",
      "Folders show their name on their cover. The timeline and the full-screen photo stay as they were.",
      "The menu is at the top, and on a phone at the bottom with a + to add something. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "1.8.1", date: "2026-12-27", title: "A timeline like a photo library",
    summary: "Photos keep their own shape, grouped by day, with a date bar to jump through the years.",
    items: [
      "Photos and videos show in their own shape, in rows that fill the width, instead of square crops.",
      "Each month is split by day, with the weekday and date above each day's photos.",
      "A date bar on the right shows the years: tap or drag along it to jump to any month.",
      "A folder's number now counts everything inside it, its subfolders included.",
    ],
  },
  {
    version: "1.7.0", date: "2026-12-27", title: "Just the photo",
    summary: "A photo or video opens full screen, with nothing else in the way.",
    items: [
      "Opening a photo or video shows only it, full screen. The buttons sit in the top corner: Info (date, folders and details), Edit for your own, and Download.",
      "On a phone, swipe left or right for the next or previous one; Info and Edit open from the bottom.",
    ],
  },
  {
    version: "1.6.0", date: "2026-12-22", title: "Shared folders next to yours",
    summary: "Folders others share with you now show on Folders and in the side panel, marked with who shared them.",
    items: [
      "Folders shows the folders shared with you below your own, marked with the name of who shared it. They're in the side panel too, under Shared with me.",
      "Install app on Android works when Umbrel's own login is on as well.",
    ],
  },
  {
    version: "1.5.0", date: "2026-12-19", title: "Family can add to shared folders, and an app on your phone",
    summary: "Let the people you share a folder with add their own photos, and install MyGallery on Android.",
    items: [
      "When you share a folder, tick Can add next to someone: they can upload photos and videos into it from Shared. What they add stays theirs; they can never change or delete yours.",
      "In your folder you see what others added, with their name below it. You can take it out of the folder, but only they can edit or delete it.",
      "Install MyGallery on an Android phone: open it in Chrome and choose Install app (or Add to home screen). It opens full screen with its own icon.",
    ],
  },
  {
    version: "1.4.0", date: "2026-12-16", title: "See it first, then Edit",
    summary: "A photo or video opens to look at; Edit shows what you can change.",
    items: [
      "Opening a photo or video shows it with its date, caption, folders and details, without fields or buttons in the way.",
      "Edit (next to the date) shows the caption, date, folders, crop and rotate, sharing and Delete. Done goes back.",
    ],
  },
  {
    version: "1.3.0", date: "2026-12-12", title: "Folders first, and your own folder covers",
    summary: "The app opens on your folders, and you choose what's on their covers.",
    items: [
      "The app now opens on Folders. All photos and videos are one click away under Photos.",
      "Choose a folder's cover: in the folder, select up to 4 photos or videos and choose Use as cover. Without a choice, the cover shows the latest ones, as before.",
      "Each folder in the side panel shows a small picture from its cover.",
    ],
  },
  {
    version: "1.2.1", date: "2026-12-11", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
    ],
  },
  {
    version: "1.1.0", date: "2026-12-10", title: "Photos in several folders",
    summary: "Put a photo or video in more than one folder.",
    items: [
      "A photo or video can be in several folders: select items and choose Add to folder, or use Add in the photo's side panel. Move still takes them out of every other folder.",
      "Take a photo out of one folder without moving it: Take out of folder in a folder, or the × next to the folder in the photo's side panel.",
      "The folder names are now below each photo and video, not on top of the picture. Inside a folder you see the other folders an item is also in.",
      "On Shared, the name of the person who shared a photo is below it too.",
    ],
  },
  {
    version: "1.0.1", date: "2026-12-09", title: "Version 1.0",
    summary: "A shorter What's new, and version 1.0.",
    items: [
      "What's new is shorter: one entry per version, with only the changes you'll notice.",
      "Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).",
    ],
  },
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
    version: "0.6.1", date: "2026-12-03", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "On Photos (all photos and videos), every photo in a folder shows that folder's name at the bottom of its tile; long names are shortened and shown in full when you point at them.",
    ],
  },
  {
    version: "0.5.2", date: "2026-12-02", title: "Crop, rotate and shared folders",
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
    version: "0.1.1", date: "2026-12-01", title: "Your photos, on your Umbrel",
    summary: "Upload photos from the browser, find them by tag and year, and share them with people on this app or through a link.",
    items: [
      "Upload many photos at once; the originals are kept as they are and the date taken is read from the camera.",
      "Photos by month, with tags: every photo gets its year automatically, and you add your own to many at once.",
      "Filter by one or more tags, and see a photo full size with its details.",
      "Share with other people on this app (they see, but can't change), or make a link with an expiry, an optional password and downloads on or off.",
      "Português (Portugal) or English (UK); your own sign-in, people managed by the admin, Public address, export and delete-all.",
      "Share links use your Public address when one is set, so they open from anywhere.",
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
