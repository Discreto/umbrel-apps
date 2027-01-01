# MyVouchers threat model

MyVouchers holds each person's vouchers: organisation, amounts, expiry dates, notes, and the **code and PIN**,
which are bearer secrets (whoever has them can spend the voucher). It also holds ntfy settings.

- **Entry points:** `/api/vouchers*` (list, add, details, edit, quick patch, reveal code/PIN, check offers now,
  delete), `/api/settings/vouchers`, `/api/settings/ntfy/test`, `/api/settings/public-address`,
  `/api/security/events`, `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`, `/api/admin/*`, `/health`.
  All but `/health` and sign-in need a session; state changes pass the CSRF guard. The hourly job (reminders,
  offers check) runs inside the app and has no entry point.
- **Trust boundaries:** the browser; the ntfy server each person chooses; the offers page or feed each voucher
  points at (untrusted content from the internet).
- **Data:** vouchers per person (owner_id on every row, every query scoped to the signed-in person); code and PIN
  AES-256-GCM with AAD `voucher:<id>:code|pin` (a ciphertext can't be moved to another voucher or field); only
  the code's last 4 characters in the clear, and none for codes shorter than 8; ntfy token encrypted.
- **Abuse cases and mitigations:**
  - Another account reading or changing a voucher (IDOR): every id is loaded with `owner_id = me`; unknown,
    malformed or someone else's id → 404 (tested for every voucher route).
  - Code/PIN leaking: never in list or detail responses, only from `POST /vouchers/:id/reveal` (CSRF-checked,
    `Cache-Control: no-store`, 60 per 10 minutes, logged as "Code shown" in Activity); never in notifications
    (ntfy.sh topics are readable by anyone who knows them); export includes them but needs the password again.
  - SSRF through the offers address [A01-4]: http(s) only, ports 80/443, no credentials, no localhost/.local/
    .lan/.internal or dotless names; every resolved address must be public (loopback, RFC 1918 incl. the Umbrel
    Docker network 10.21.0.0/16, CGNAT, link-local and cloud metadata, multicast, ULA refused), checked inside
    the socket's own DNS lookup (no rebinding window) and again on each of at most 3 redirects; 15 s, 2 MB,
    HTML/XML/RSS/Atom only. Validated on save too (400).
  - SSRF through the ntfy server: same checks as the other apps (no metadata/link-local/multicast, no path or
    credentials, redirects refused); private LAN allowed on purpose for a self-hosted ntfy.
  - Malicious offers content: parsed with bounded regexes (200 items, 200-character titles, control characters
    and `< >` removed, links must be http(s) and on the same site for web pages); rendered by React as text;
    links open with `rel="noopener noreferrer"`. Never executed or shown as HTML.
  - Stored XSS via a voucher's website link: only http(s) URLs accepted (`javascript:`/`data:` → 400).
  - Resource abuse: 1,000 vouchers per person, 1,000 remembered offers per voucher, offers check 30/hour on
    demand and at most 20 pages per hourly run (each at most once in 20 hours), 64 KB request bodies.
  - Notification spam: one reminder per voucher, threshold and expiry date; one offers notification per check.
  - Changing where notifications go (ntfy server/topic/token) needs the password again (A06-4); only an admin
    switches the daily offers check; deleting all data needs the password and typing DELETE.

## Vouchers without internet (1.7.0)

- Entry points: none on the server; no route, permission or outgoing connection changes. New in the browser: a service worker
  (`/sw.js`) and IndexedDB, both only on https and only for this address.
- Trust boundary: the device. A saved copy is readable **without signing in**, as the sign-in needs the Umbrel. Anyone holding
  the unlocked device can read it: accepted by the owner, and said next to the button.
- Limits on that: nothing is saved until the person presses the button on that device; signing out clears everything first, even
  without a connection; someone else signing in on the browser clears it too. Each renewal checks in the same
  transaction that the copy (or the choice) is still there, so one running during a sign-out can't bring it back.
- Not covered: a lost device can't be cleared from afar ("sign out other devices" ends its session, not its copies).
- The service worker never stores or answers `/api/` or `/health`, and never keeps a redirect, an error or another page (Umbrel's
  login) in the app's place (tested).
- Shown by React as text, like the live data. Nothing can be changed offline, so there is nothing to merge.
- Data kept: the chosen vouchers **with their code and PIN in the clear** in the browser's storage, as they must work at a till
  without the Umbrel. Encrypting them with a key kept beside them would protect nothing. Chosen one by one; offers, photos and files are
  left out. On screen they stay as dots until asked, as in the app.
- The code is read through the existing `POST /vouchers/:id/reveal` (logged as "Code shown", rate limited), when saving and after a
  change, not at every start. A used or deleted voucher leaves the device at the next start with a connection (tested).
- **Keep all (1.7.1):** one choice per device that also covers vouchers added later, asked for by the owner. The button says that
  anyone using the device sees every code and PIN. Same storage, clearing and transaction check as above; no new route. Codes are
  read for new and changed vouchers only, at most 40 at once, so the reveal limit (60 in 10 minutes) is neither raised nor used up.
