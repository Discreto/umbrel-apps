# Changelog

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
