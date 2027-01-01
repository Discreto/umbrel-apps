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

## 3c. Carrier logos (0.4)

Entry point `GET /api/carrier-logo/:key`, behind the session like every /api route, rate-limited (300/min).
The key must match `^[a-z0-9]{1,20}$` and be in the fixed CARRIERS list, which maps it to a carrier website
(postnl.nl, dhl.com, …): no user-supplied domain or URL reaches the fetcher, so SSRF needs a compromised
carrier site. The fetcher still applies MyFinances' checks (public host names only; every DNS answer checked
against private, loopback, link-local, CGNAT, metadata ranges and pinned; redirects followed by hand, ≤3,
each re-checked; 6 s; 300-400 KB caps). Only PNG/JPEG/ICO pass (magic bytes), never SVG; served with the
type from the bytes and `nosniff`. Files are written as `DATA_DIR/logos/<domain>.<ext>` (0600) with a
path-traversal guard; a `.none` marker stops repeated fetches for a carrier without an icon.

## 4. Logging

Security events (sign-in, settings, package added/received, automatic checks, deletes, exports) with time, IP and
request id. Tracking numbers, postcodes, names and shops are redacted from logs.

## 5. Export and delete

`GET /api/export/all` (re-auth, 5 per 10 min) and `POST /api/data/delete-all` (re-auth plus typing DELETE).

## Notifications and carrier links (0.6.0)

- ntfy server and Home Assistant webhook are owner-chosen outbound URLs: http(s) only, no credentials, fixed
  shapes (ntfy: server only; Home Assistant: `/api/webhook/<id>`), unspecified/link-local/metadata/multicast
  addresses refused after DNS and checked again before every send; LAN allowed on purpose; redirects refused;
  15 s timeout. The ntfy token and the webhook address (its id is a secret) are AES-256-GCM encrypted; saving
  either needs the password again. Notes hold the package name, carrier and latest event only.
- Carrier tracking links are built from a fixed table; the number is A-Z/0-9 and the postcode a Dutch
  postcode, both URL-encoded; links open in a new tab with `noopener noreferrer`. The custom carrier name is
  plain text (60 characters) and only selects a table entry.

## Keys from MyKeys (1.6.0)

- Asked for every minute at an address set by the package, in AES-256-GCM boxes under this app's own secret, so no other
  container can read or fake an answer. The copy is stored encrypted like an own key and never returned by a route.
- The app lets go of its own key only when MyKeys says it has it. While MyKeys answers, keys can't be changed here (409).
- A key arriving or leaving never changes which service is used. See `mykeys/docs/security/threat-model.md`.
