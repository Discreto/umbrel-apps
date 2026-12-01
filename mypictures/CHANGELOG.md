# Changelog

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
