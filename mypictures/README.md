# MyGallery

Your photos and videos on your own Umbrel: upload them from the browser, find them by month and tag, and share them.
(Called MyPictures until 0.2.0; the app ID, address and data are unchanged.)

- **Videos** too (MP4, MOV, WebM; up to 2 GB each), sent in 32 MB pieces so they also go up through a
  Cloudflare tunnel; the browser takes a thumbnail from a frame. They play in the viewer with seeking.
  (iPhone HEVC videos play in Safari; other browsers may only offer the download.)
- **Upload** many photos at once (JPEG, PNG, WebP; up to 40 MB each). Originals are kept unchanged; the
  browser makes a small thumbnail and reads the date taken from the camera (EXIF), or the file date.
- **Folders** and subfolders (up to 6 levels), each photo or video in one folder (or none): upload straight
  into a folder, or select many and Move them. Deleting a folder never deletes photos; its contents move up.
  (Until 0.3.0 there were tags; they became folders, years excepted.)
- **Photos by month**, newest first, with a year filter.
- **Viewer**: full size with previous/next (arrow keys), caption, tags, who it's shared with, download.
- **People**: the account made at setup is the admin and adds or removes people (Settings → People). Each
  person has their own photos; others only see what is **shared with them**, view-only (Shared screen).
- **Share links**: anyone with the link sees the chosen photos, with an expiry (1 day to never), an optional
  password and downloads on or off. The link is shown once; only its hash is stored. Stop or remove links
  under Shared → My links.
- English (UK) and Portuguese (Portugal); own sign-in (username + password, recovery codes), Settings →
  Public address, export and delete-all, the same design and security base as the other apps of this store.

Photos are stored in the app's data folder (`photos/`, random names, mode 0600) and in Umbrel backups.

**Share links and Umbrel login.** The link page (`#s/…`) and its API (`/api/public/links/…`) need no app
account, but Umbrel's own login still sits in front of the app. For people outside your Umbrel to open a
link, publish the app through your tunnel and switch off "Require Umbrel login" for MyPictures; the app's
own sign-in keeps everything else private. Originals keep their camera details (EXIF, including GPS when
the camera wrote it), also when shared or downloaded through a link.

Install, development and release work like MyParcels (`../myparcels/README.md`), with `mypictures` as the
name and port 3967 on Umbrel. Big video uploads need free space on the Umbrel's disk.
