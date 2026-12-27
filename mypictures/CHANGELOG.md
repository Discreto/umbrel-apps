# Changelog

## 1.9.3 (2026-12-27)

- A folder with subfolders shows "N folders · M items" under its name (everything inside, each item once) instead of "0 photos" when nothing is directly in it.
## 1.9.2 (2026-12-27)

- Shared UI kit: `useUpdateCheck` in the app frame. On start, on focus and when the app comes back to the screen (and every 30 minutes) it fetches the page bypassing caches, compares the module script with the running one, and reloads once per new version.
## 1.9.1 (2026-12-27)

- Release fix: the 1.9.0 pin pointed at the image built earlier the same day for the new look (tag 1.9.0 was reused), so favourites, archive, trash, "On this day", search and the subfolder counts never reached the device. No code change.
## 1.9.0 (2026-12-27)

- Favourites: each person marks their own (`photo_favourites`), also on photos shared with them; `list=favourites`.
- Archive (`photos.archived_at`): off the timeline, still in folders, shares and links; `list=archive`.
- Trash (`photos.trashed_at`): delete moves to the trash, hidden from everyone but the owner (folders, shares, links, counts, covers); restore, delete for good, empty; deleted for good after 30 days (hourly sweep).
- "On this day" (`GET /api/photos/memories`) and search (`q=` on name, caption, tags, folder names) on Photos.
- Fixed: the leftover-file sweep at start-up removed edited versions older than a day.
## 1.8.1 (2026-12-27)

- A folder's number (side panel and folder cards) counts everything in it and its subfolders, each item once; a folder holding only subfolders no longer shows 0. `GET /api/folders` adds `total` per folder; `count` (items directly in it) is unchanged.
## 1.9.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- Folders show their name on their cover. The timeline and the full-screen photo stay as they were.
- Web app only: no server, API or data change.

## 1.8.0 (2026-12-27)

- Timeline in justified rows: every photo and video keeps its shape (ratios capped at 3:1), full rows fill the width at about 220 px high (180 on medium screens, 110 on phones), the last row of a day keeps that height. Grouped by month, then by day ("Thu 24 Dec" / "quinta 24 de dez"). Folder and owner names sit over the bottom of the tile.
- Date scrubber beside the photos when there's more than one month: years marked, a dot per month, sized by how many photos it has; tap or drag to jump to a month (its name shows beside the pointer). It stays in view while scrolling.
- No server or API change.
## 1.7.0 (2026-12-27)

- The viewer is full screen and shows only the photo or video. Top bar (over the picture): back on the left; Info, Edit (your own only) and Download on the right. Info and Edit open a panel on the right (desktop) or from the bottom (phone); I toggles Info. A new photo opens without Edit.
- Phones: swipe sideways (when not zoomed in) for the next or previous item; the arrow and zoom buttons show only on larger screens (pinch and double-tap still zoom).
- No server or API change.
## 1.6.0 (2026-12-22)

- Folders shared with you show on Folders below your own folders, under a "Shared with me" heading, each marked with the share icon and the name of who shared it, and in the side panel under "Shared with me". Opening one goes to it on Shared (new address `#shared/<folder id>`, so the back button works).
- Install app on Android: the manifest link now has `crossorigin="use-credentials"`. Without it Chrome fetched the manifest without cookies, and with "Require Umbrel login" on, Umbrel's login page answered instead, so Chrome said "This app cannot be installed".
- No server or API change.
## 1.5.0 (2026-12-19)

- Shared folders can let people add: in Share folder, tick **Can add** next to someone and they can upload photos and videos into it (and its subfolders) from Shared. What they add stays theirs (they can edit or delete it, you can't); you see it in your folder with their name and can take it out of the folder. Everyone the folder is shared with sees it. Turning Can add off or stopping the share stops new uploads going in; what was added stays.
- Installable on Android: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- Under the hood: migration 9 adds `folder_access.can_add` (0 by default, so every existing share stays view-only). `POST /api/folders/:id/share` takes an optional `canAdd`; `GET /api/folders/:id/sharing` and `GET /api/shared-folders` return it. An upload's `x-folder` is accepted when the folder is yours or shared with you with Can add (checked up the folder tree); anything else still lands outside folders. A photo is visible to the owner of a folder it is in. `POST /api/photos/folders` with `add: false` lets a folder's owner take anyone's item out of it. A person's own folder ids no longer include folders of others (so "Not in a folder" counts what you added to someone else's folder). The activity log notes uploads into someone else's folder.
## 1.4.0 (2026-12-16)

- Opening a photo or video shows it read-only: date, caption, folders (links), details and who it is shared with. For your own photos, **Edit** next to the date shows the caption field, date change, folder add/move/take out, crop and rotate, stop sharing and Delete; **Done** goes back. Each photo opens read-only again. Shared photos (someone else's) stay read-only as before. No API change.

## 1.3.0 (2026-12-12)

- The app now opens on Folders. All photos and videos are one click away under Photos. Folders is first in the menu, and the logo leads there too.
- Choose a folder's cover: in the folder, select up to 4 photos or videos and choose Use as cover. Without a choice, the cover shows the latest ones, as before. The folder's ⋯ menu has "Cover: latest photos" to go back.
- Each folder in the side panel shows a small picture from its cover.
- Under the hood: migration 8 adds `folder_covers`; `PUT /api/folders/:id/cover` takes up to 4 of your items that are in the folder or below it. A cover photo that later leaves the folder drops off the cover, so a shared folder's cover never shows anything outside the share.

## 1.2.1 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 1.2.0 (2026-12-11)

- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 1.1.0 (2026-12-10)

- A photo or video can be in several folders: select items and choose Add to folder, or use Add in the photo's side panel. Move still takes them out of every other folder.
- Take a photo out of one folder without moving it: Take out of folder in a folder, or the × next to the folder in the photo's side panel.
- The folder names are now below each photo and video, not on top of the picture. Inside a folder you see the other folders an item is also in.
- On Shared, the name of the person who shared a photo is below it too.
- Under the hood: folder membership moves to its own table (migration 7, automatic and safe to rerun); every item keeps the folder it was in. Folder links, shared folders and counts follow all of an item's folders; an item in several folders counts once in the total. The data export lists `folder_ids` per item.

## 1.0.1 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 1.0.0 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.
- Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).

## 0.7.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 0.6.1 (2026-12-03)

- On Photos (all photos and videos), every photo in a folder shows that folder's name at the bottom of its tile; long names are shortened and shown in full when you point at them.

## 0.6.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- People are managed in Settings → People, the same as in the other apps: approve requests, make someone admin, turn an account off, set a new password.

## 0.5.2 (2026-12-02)

- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 0.5.1 (2026-12-02)

- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 0.5.0 (2026-12-02)

- Crop and rotate photos: drag the frame or its corners, pick a shape (1:1, 4:3, 3:2, 16:9), turn left or right. The original is kept, and Undo edits brings it back.
- Share whole folders with people on the app: they see everything in the folder and its subfolders under Shared, including what you add later.
- Links to a folder: anyone with the link sees what's in the folder now, not just the photos it had when the link was made.

## 0.4.0 (2026-12-02)

- Zoom into photos: mouse wheel or pinch, double-click or double-tap, drag to move around, and + / − buttons.
- Details: camera, lens, exposure, ISO, where the photo was taken (with a map link), file type, size and resolution.
- Change the date and time of a photo or video with the pencil next to it.
- New address: mygallery.pinheiroferreira.com (a Public address on mypictures. moves over by itself; the old address keeps working, so links already sent still open).

## 0.3.0 (2026-12-01)

- Folders instead of tags: folders and subfolders (up to 6 levels), each photo or video in one folder. Upload straight into a folder, or select items and choose Move.
- Your tags became folders (years excepted); a photo that had several tags went to the first one alphabetically.
- Filter by year with the chips above the photos. Folders are in the side panel and under Folders; deleting a folder never deletes photos: what was in it moves up a level.

## 0.2.0 (2026-12-01)

- Videos: MP4, MOV and WebM up to 2 GB, uploaded in pieces (also through a Cloudflare tunnel), with a thumbnail, the length on the tile and a player that can seek; in share links too.
- MyPictures is now called MyGallery. Same app, address and data.

## 0.1.1 (2026-12-01)

- Share links use your Public address when one is set, so they open from anywhere.
- Dialog titles keep their icon on the same line.
- The breadcrumb of a tag no longer repeats “Photos”.
- Dates in Settings and the activity log use Portuguese month names when Portuguese is chosen.
- A missing Portuguese text in Settings → Security is translated.

## 0.1.0 (2026-12-01)

- First release: photo upload (JPEG/PNG/WebP checked by their bytes, 40 MB, originals kept, browser-made
  thumbnails, date from EXIF), photos by month, automatic year tags and bulk tagging, tag filters, viewer
  with caption and tags, people managed by the admin, sharing with people (view-only), share links (hashed
  token, expiry, optional password, downloads on/off, revoke); account, sessions, CSRF, headers, logging,
  public address, export and delete-all from the shared base.
