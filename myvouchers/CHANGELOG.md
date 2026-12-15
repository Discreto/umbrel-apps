# Changelog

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
