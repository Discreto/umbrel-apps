# Changelog

## 1.7.2 (2027-01-02)

- The start screen starts with the figures: the banner of the voucher that expires first is gone, as in MyCollections. Web app only.
- Portuguese: the label "A expirar" fits on a narrow phone.

## 1.7.1 (2027-01-01)

- Settings → General → Without internet: keep all vouchers in use on the device, with new and changed ones added at each start. Codes are read only for new and changed vouchers, at most 40 at once (the limit is 60 in 10 minutes); the rest follow next time. Web app only.

## 1.7.0 (2027-01-01)

- Vouchers without internet, chosen one by one: Keep on this device on a voucher's page saves it with its code and PIN, and the QR code or barcode is drawn without a connection. Photos, files and offers are not included.
- A saved voucher renews when it changes (its code is read again only then, logged as "Code shown") and leaves the device when it is marked as used or deleted, on signing out, or when someone else signs in.
- A service worker keeps the app's own files (never `/api/` answers). Needs the https address. No server, API or data change; no new dependency.

## 1.6.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- The start screen opens with the voucher that expires first, then the total value and how many expire soon.
- Web app only: no server, API or data change.

## 1.5.1 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 1.5.0 (2026-12-18)

- By organisation: the organisations can be ordered A–Z (as before, the default) or by expiry date, so the one whose
  voucher expires first comes first (vouchers without a date last); in Used & expired the choice is Most recent.
  Remembered per browser. Inside each organisation the vouchers keep the list's order. No API change.

## 1.4.0 (2026-12-16)

- The voucher page is read-only: the inline Balance left field, the reminders toggle, adding/removing files and Delete voucher moved into **Edit**. Mark as used / Put back in use and Show/Copy/QR stay on the page. The Edit form lists the saved photos and PDFs with remove (deleted on Save, kept on Cancel) and keeps at most 10 in all. No API change.

## 1.3.1 (2026-12-16)

- Organisation groups can be collapsed (one by one, or all at once); remembered per browser. Searching opens them.

## 1.3.0 (2026-12-16)

- Vouchers and the archive can be grouped by organisation (remembered per browser), each group with its total
  available per currency.

## 1.2.0 (2026-12-16)

- Photos and PDFs per voucher (at most 10 MB each, 10 per voucher, 300 MB per person), type checked by magic bytes
  (JPEG, PNG, WebP, GIF, PDF; no SVG/HTML), stored encrypted (AES-256-GCM, key derived per purpose, voucher and file
  id as associated data) under random names in `data/files`, served with a sandbox CSP; PDFs as a download. Orphans
  swept at start and every 6 hours. The 10 MB body limit applies to the upload route only; everything else stays 64 KB.
- Phone photos are shrunk in the browser (max 2400 px, JPEG) before upload, which drops EXIF/GPS.
- A scanned code keeps its barcode type (migration 2: `vouchers.code_format`, `voucher_files`) and can be shown again
  as a barcode or QR code (zxing-wasm writer, bundled, loaded on demand). Any code, also a typed one, can be shown as a
  QR code or a Code 128 barcode.

## 1.1.0 (2026-12-15)

- Scan a voucher's barcode or QR code with the camera (https) or from a photo. Decoding runs in the browser with
  zxing-wasm, bundled with the app (no CDN); CSP gains `'wasm-unsafe-eval'` only, and `camera=(self)`.
- Organisation logos: each website's own icon, fetched once by the Umbrel through the SSRF-safe fetcher, kept in
  `data/logos`; PNG/JPEG/ICO/GIF/WebP checked by magic bytes, no SVG, served with a sandbox CSP. Only hosts of the
  person's own vouchers and the known organisations.
- Organisation picker: your own organisations (from your vouchers) and suggestions, with logos; "Add …" for any new name.
- Offers feed/page filled in from known organisations (KLM, Continente, Podium) or found on the website (RSS/Atom
  `<link rel="alternate">`, else a same-site offers link). `POST /api/organisations/discover`, rate-limited.

## 1.0.0 (2026-12-15)

First release.

- Vouchers: organisation, description, amount and balance, currency, expiry date, code, PIN, website, note.
- Codes and PINs encrypted at rest (AES-256-GCM, voucher id and field bound as associated data); shown only on request.
- Expiry reminders with ntfy, on the days each person chooses; never with the code or PIN.
- Offers to use it on: one offers page or RSS/Atom feed per voucher, read once a day from the Umbrel (SSRF-guarded),
  new items listed on the voucher with price and "fits", optional keywords, one notification.
- Archive for used and expired vouchers; mark used, put back in use, update the balance.
- Shared sign-in, people, Pocket ID, Public address, activity log, export (with codes, password first), delete all.
- English (UK) and Portuguese (Portugal).
