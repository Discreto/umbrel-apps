# MyGallery threat model

MyGallery holds the photos people upload, their tags and captions, who they are shared with, and share links.
Several people can use one install; each person's photos are private to them unless shared.

- **Entry points:** `/api/photos*` (upload, thumbnail, list, file, caption, tags, delete, share), `/api/tags`,
  `/api/people`, `/api/users*` (admin), `/api/links*`, `/api/settings/public-address`, `/api/security/events`,
  `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`, `/health`, and the **public** share-link routes
  `/api/public/links/:token`, `…/unlock`, `…/photos/:id`. Everything else needs a session.
- **Trust boundaries:** the browser (untrusted input), other people on the same install (untrusted towards
  each other's photos), anyone holding a share link (anonymous), and the app's data folder.
- **Data:** photos (originals, may carry EXIF incl. GPS), thumbnails, tags, captions, file names, sharing rows,
  link token hashes and Argon2id hashes of link passwords.
- **Abuse cases and mitigations:**
  - Malicious upload (SVG/HTML posing as an image, polyglots, huge files): type decided by magic bytes
    (JPEG/PNG/WebP; thumbnails JPEG only), 40 MB cap for photos and 1 MB for thumbnails (413), random names
    outside the web root (0600), served only through the API with the detected type, `nosniff` and
    `CSP: default-src 'none'; sandbox`; 2,000 uploads per hour per IP; 200,000 photos per install.
  - Path traversal: stored names must match `^[0-9a-f]{32}\.bin$` before any file access.
  - IDOR between people: every photo is loaded with the owner check (change) or owner-or-shared check
    (view); anything else is 404 and logged as `permission_denied`. Sharing, tagging, captions, deleting
    and links only accept your own photos; links can only be revoked by their owner.
  - Privilege: only the first account (admin) adds or removes people, sees the activity log and sets the
    public address; adding and removing people needs the password again (A06-4). The admin can't remove
    themselves. New people get their own recovery codes (shown once to the admin).
  - Share link guessing / leaks: 192-bit CSPRNG tokens, only SHA-256 stored, shown once; expired, revoked,
    unknown and malformed tokens all return 404. Links only expose the photos in them.
  - Password links: Argon2id hash; unlock rate-limited per IP (20/15 min) and per link (10/15 min), failures
    logged; access keys are an HMAC of link id + expiry (12 h) with a per-install key, so they can't be forged
    or reused on another link, and die when the link is stopped or expires. Downloads only when allowed.
  - The public routes are an explicit, narrow exception in `requireSession` (GET/POST under
    `/api/public/links/`); they still pass CSRF, headers, body limits and rate limits.
  - EXIF in originals: shared photos keep their metadata (incl. GPS if the camera wrote it); shown in the
    README. Thumbnails are re-encoded and carry none.
  - Destructive actions: deleting photos asks for confirmation; deleting all your photos needs the password
    again and typing DELETE.

## Videos (0.2.0)

- **Entry points:** `POST /api/videos` (start, with the size), `PUT /api/videos/:id?offset=` (one piece,
  `application/octet-stream`, 33 MB body limit), `POST /api/videos/:id/finish` (metadata), `DELETE
  /api/videos/:id` (cancel). All need a session; an upload belongs to who started it (404 for anyone else).
- **Abuse cases and mitigations:**
  - Huge or endless uploads: the size is declared up front (2 GB at most, 413), pieces must arrive in order
    (409) and can't go past the size (413); at most 3 uploads per person at a time (429); idle uploads are
    dropped after an hour, and unreferenced files older than a day are removed at start-up. The request
    timeout is 15 minutes per piece.
  - Something else posing as a video: after the last piece the type is decided by the first bytes (MP4/MOV
    "ftyp" without an image brand such as HEIC/AVIF, or WebM/EBML); anything else is deleted and refused (415).
  - Serving: same as photos (owner or shared-with check, detected type, `nosniff`, `CSP: default-src 'none';
    sandbox`), plus byte ranges for seeking. The page CSP gains `media-src 'self' blob:` (blob: only for the
    browser making a thumbnail from the local file before upload).
  - Disk full: a failed write is reported (507) and the upload can be cancelled; nothing half-written is
    listed as a video.

## Folders (0.3.0)

- **Entry points:** `GET/POST /api/folders`, `PATCH/DELETE /api/folders/:id`, `POST /api/photos/move`, and
  `?folder=` on `GET /api/photos`; uploads take an `x-folder` value. All behind session + CSRF.
- **Abuse cases and mitigations:** every folder id is checked to be the caller's (404 and `permission_denied`
  otherwise), also for uploads (an unknown or foreign folder means "no folder") and moves; names are plain
  text (no `/ \ < >`, 80 characters), unique per level; no cycles (a folder can't move into itself or below
  itself); at most 6 levels and 2,000 folders per person; deleting a folder moves its contents up instead of
  deleting anything. The tags-to-folders migration only reads each owner's own tags.

## Details and dates (0.4.0)

- `GET /api/photos/:id/details` (session + CSRF; owner or shared-with, else 404) reads EXIF from the first
  256 KB of the original with every offset bounds-checked (fuzz-tested), strips control characters and `< >`
  from text fields and caps them at 200 characters; React renders them as text. GPS is shown to who may see the
  photo, as the original (downloadable by them) holds it anyway; share-link visitors don't get this endpoint.
- Changing the date uses the existing `PATCH /api/photos/:id` (owner only, range-checked number).
