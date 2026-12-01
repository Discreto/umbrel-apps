# MyPictures threat model

MyPictures holds the photos people upload, their tags and captions, who they are shared with, and share links.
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
