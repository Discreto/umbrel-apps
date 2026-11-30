# MyParcels threat model

MyParcels holds a list of your packages: tracking numbers, names you give them, shops, an optional postcode, and
the tracking updates. It runs on a home server (Umbrel), behind Umbrel's login by default, but must stay safe when
that login is off, over Tor and from other devices on the LAN (U-06).

**Actors:** the owner (trusted, signed in); other devices on the LAN or Tor (untrusted); other containers on
Umbrel's Docker network (untrusted, U-10); 17TRACK (data processor; its answers are untrusted data).

## 1. Account, sessions, CSRF, headers

Same implementation as CV Matcher and MyFinances: first-run account that locks setup, Argon2id passwords with the
ASVS policy and a breached/common list, 10 hashed recovery codes, HttpOnly SameSite=Strict session cookies rotated
at login and on password change, idle and absolute timeouts, throttling and lockout, re-authentication for
critical actions (17TRACK key, export, delete all, new recovery codes), Origin + Sec-Fetch-Site CSRF checks, a CSP
without inline scripts, nosniff, same-origin referrer, frame-ancestors 'self'. Every API route needs a session
(tested route by route).

## 2. Packages

- **Entry points:** `GET/POST /api/parcels`, `GET/PATCH/DELETE /api/parcels/:id`, `POST /api/parcels/:id/{check,received,restore}`, `POST /api/parcels-check-all`.
- **Abuse cases:** script in a name or shop; odd characters in a tracking number reaching the API; flooding 17TRACK
  (quota) or the CPU; IDOR (single-user app, but ids are still validated).
- **Mitigations:** zod schemas with `.strict()`, plain text only (no `<`, `>` or control characters), length caps;
  tracking numbers reduced to A-Z0-9 (6-40) without regex on the raw input; postcodes checked as 1234AB; ids must
  be UUIDs; React renders everything as text. Rate limits on adding (60/h) and checking (30/h); one refresh at a
  time; automatic checks only for packages that are due; archived packages are never checked.

## 3. 17TRACK

- **Entry points:** outbound only. The host is fixed in config (`https://api.17track.net`), so there is no SSRF
  surface; redirects are refused; TLS verification on; 20 s timeout; answers capped at 4 MB and parsed field by
  field (wrong types are dropped).
- **Data sent:** tracking numbers and, for PostNL, the postcode you entered. Never names, shops or anything about
  your account.
- **Key:** checked before saving (quota read), stored AES-256-GCM with an HKDF subkey of the app secret, only
  `…last4` is ever shown, removing or replacing it needs re-authentication and is logged.

## 3b. pkge.net (0.3)

Same rules as 17TRACK: outbound only to the fixed host `https://api.pkge.net/v1` (config enum, no SSRF), TLS on,
redirects refused, 20 s timeout, 4 MB answer cap, field-by-field parsing. Sent: tracking numbers and, for PostNL,
the postcode you entered (`zip`, `destinationCountry=NL`). The key is AES-256-GCM encrypted, shown as `…last4`,
tested with a free request before saving; saving, removing or switching service needs re-authentication.
pkge.net's own error codes (900-910) are handled as answers, not outages.

## 4. Logging

Security events (sign-in, settings, package added/received, automatic checks, deletes, exports) with time, IP and
request id. Tracking numbers, postcodes, names and shops are redacted from logs.

## 5. Export and delete

`GET /api/export/all` (re-auth, 5 per 10 min) and `POST /api/data/delete-all` (re-auth plus typing DELETE).
