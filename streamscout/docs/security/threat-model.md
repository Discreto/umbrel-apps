# StreamScout threat model

StreamScout is a single-user Umbrel app. You search a series or movie, and it shows,
season by season, which countries stream it, on which services, and whether the user's VPN
has servers there. Its only data source is TMDB's watch-provider API (data by JustWatch).

What it stores (all under `/data`):

| Data | Sensitivity | Where |
|---|---|---|
| Account: username, Argon2id password hash | High | `streamscout.db` → `users` |
| Session hashes, recovery-code hashes | High | `sessions`, `recovery_codes` |
| TMDB key or read access token | High (third-party credential) | `settings`, AES-256-GCM encrypted |
| Preferences (home country, subscriptions, VPN choice, custom VPN country list) | Low | `settings` |
| Security events (time, IP, event name) | Medium (IP addresses) | `security_events` |
| Image cache (posters, service logos) | Public, rebuildable | `cache/img/` (excluded from backups) |
| Secret key (only when run without Umbrel) | High | `secret.key`, mode 0600 |

No viewing history or search history is stored.

Trust boundaries:

1. **Browser ↔ app.** The app may be reachable on the LAN, over Tor, or with "Require
   Umbrel login" switched off. Umbrel's login is a second layer only. Everything behind
   `/api/*` needs the app's own session.
2. **App ↔ upstream API.** TMDB (`api.themoviedb.org`) and its image host
   (`image.tmdb.org`) are outside our control. Their responses are untrusted data: they are validated, size-capped and never
   rendered as HTML.
3. **App ↔ Umbrel Docker network.** Treated as hostile. The app has no unauthenticated
   admin surface. The only unauthenticated paths are `/health`, the static UI files and the
   auth endpoints.
4. **App ↔ disk.** `/data` holds the only durable state. The process runs as 1000:1000,
   with `umask 077` and a read-only root filesystem.

---

## Feature: first-run setup

- **Entry points:** `GET /api/auth/status`, `POST /api/auth/setup`.
- **Data touched:** `users`, `recovery_codes`, `sessions`, `security_events`.
- **Abuse cases:** someone on the LAN reaches a fresh install before the owner does and
  claims it; setup is called again later to take over the account; weak passwords.
- **Mitigations:** Umbrel login protects the route on first run (app_proxy auth on).
  Setup runs inside a transaction that refuses if any user exists, so it locks for good
  (403). Password policy: 12–128 characters, checked against a 10,000-entry common-password
  list. Setup is rate-limited per IP. 10 recovery codes are shown once and stored as sha256.

## Feature: login, sessions, logout

- **Entry points:** `POST /api/auth/login`, `POST /api/auth/logout`, the session cookie.
- **Data touched:** `users`, `sessions`, `security_events`.
- **Abuse cases:** password guessing; user enumeration; stolen or fixed session cookie;
  CSRF; a session that never expires on a shared device.
- **Mitigations:** Argon2id (m=19456 KiB, t=2, p=1, 16-byte salt). Delays per IP and per
  account (after 5 failures: 1 min, doubling to 15 min); the account locks after 10 failures
  in a row and is unlocked with a recovery code. One generic error message, and a dummy
  hash is checked for unknown usernames so timing is similar. Sessions are 32 random bytes;
  only their sha256 is stored. The cookie is HttpOnly, SameSite=Strict, Path=/, and Secure
  over https. A new session is issued at login, and all other sessions are removed on a
  password change. Timeouts: 12 h idle, 30 days absolute. Logout deletes the session on the
  server. "Sign out other devices" is in Settings → Security.

## Feature: account recovery

- **Entry points:** `POST /api/auth/recover`.
- **Abuse cases:** guessing recovery codes; reusing a code.
- **Mitigations:** codes are 128-bit random, single use, stored as sha256; the endpoint is
  rate-limited per IP and logs every attempt; success resets the password, unlocks the
  account and signs out every device.

## Feature: critical actions (re-authentication)

- **Entry points:** `POST /api/auth/reauth`, then change password, regenerate recovery
  codes, delete all data.
- **Abuse cases:** an unlocked, unattended browser is used to take over or wipe the account.
- **Mitigations:** these actions need the password entered within the last 5 minutes on
  that session; otherwise 401 `reauth`.

## Feature: settings and the TMDB key

- **Entry points:** `GET/POST /api/settings`.
- **Data touched:** `settings`.
- **Abuse cases:** reading the stored key back; key theft from a backup or disk image;
  injecting odd values (huge lists, prototype keys).
- **Mitigations:** the key is write-only (the API only says whether one is set). It is never
  put in code, images, `.env.example`, tests or logs [C-05]; the owner pastes it in the app. They are
  encrypted with AES-256-GCM using a key derived (HKDF) from the per-install secret, which
  comes from Umbrel's `derive_entropy`, or from `/data/secret.key` (0600) without Umbrel.
  Every field is checked against a fixed schema (type, length, allowed values); unknown
  fields are refused.

## Feature: search and availability report (outbound calls)

- **Entry points:** `GET /api/search`, `GET /api/title/:type/:id`.
- **Data touched:** settings (read); outbound requests to fixed hosts.
- **Abuse cases:** using the app to make requests to internal hosts (SSRF); making the Pi
  hammer upstream APIs (DoS, bans); a hostile or broken upstream response (huge body,
  `__proto__` keys, HTML/script in titles, `javascript:` links). A leaked TMDB key being
  used to exhaust the owner's quota.
- **Mitigations:** the user never supplies a URL. Outbound requests go only to
  `api.themoviedb.org` and `image.tmdb.org`, over https on port 443, with the address checked after DNS resolution and
  pinned for the connection, private/loopback/link-local/metadata ranges blocked, no
  redirects followed, TLS verification on, a 20 s timeout and a 5 MB size cap. Responses
  are parsed into `Map`s or prototype-free objects; country codes must match `^[A-Z]{2}$`.
  The UI only uses `textContent`, never `innerHTML`; links from upstream are shown only if
  they are `https:`. Per-session rate limits on search and report. Results are cached for
  6–24 h.

## Feature: subscription picker (service list)

- **Entry points:** `GET /api/providers` (session required, rate-limited like search).
- **Data touched:** none stored except the chosen names in `settings.myServices`.
- **Abuse cases:** a hostile provider list (markup in names, huge lists); storing odd values.
- **Mitigations:** names are length-capped, names containing `<` or `>` are dropped, the list
  is capped at 2,000 entries and rendered as text; `myServices` accepts up to 100 names of up
  to 80 plain characters.

## Tool: standalone test page (`scripts/build-test-page.js` → `dist/streamscout-test.html`)

Not part of the app or the Docker image. It lets the owner try a TMDB key from their own
browser before installing.

- **Entry points:** the owner opens the file locally (or hosts it on a static site).
- **Data touched:** the TMDB key, in page memory only (no localStorage, no cookies); nothing
  else is stored.
- **Abuse cases:** the key leaking through the page; hostile TMDB data running script.
- **Mitigations:** the file's own CSP allows network access only to `api.themoviedb.org`
  and images only from `image.tmdb.org`; `referrer` is off; `credentials: "omit"`. It uses
  the same `server/core.js` validation and the same `textContent`-only UI. It needs
  `'unsafe-inline'` for its scripts because it is a single file; the app itself does not.

## Feature: image proxy

- **Entry points:** `GET /api/img?u=…` (session required).
- **Abuse cases:** SSRF through the `u` parameter; serving hostile content (SVG with
  script, HTML) from our origin; filling the disk.
- **Mitigations:** the URL must be https on `image.tmdb.org` (TMDB image paths are checked
  against `^/[A-Za-z0-9_-]+\.(jpg|png|webp)$` before a proxy URL is even built), and passes
  through the same SSRF-safe fetch. Only PNG, JPEG, WebP and GIF are accepted, checked by magic bytes, max
  2 MB. Files are stored under `/data/cache/img/` by sha256 name, never executed, served with
  `nosniff` and a strict content type. The cache is capped (oldest files removed past 200 MB)
  and is excluded from backups.

## Feature: security log

- **Entry points:** written by the server; read via `GET /api/security/events` (paginated).
- **Abuse cases:** log injection; secrets leaking into logs.
- **Mitigations:** structured JSON to stdout plus a `security_events` table; a redaction
  filter drops passwords, cookies, tokens, keys and codes; CR/LF are escaped; event names
  come from a fixed list.

## Out of scope / not present

No uploads, no exports, no webhooks, no API tokens, no LLM, no plugins or downloaded code,
no widgets. If any of these are added, extend this file first.

## Feature: VPN choice and dropdown filters (2.1)

- **Entry points:** `GET /api/vpns` (session required, like every private route);
  `POST /api/settings` with `vpnProvider` and `customVpnCountries`.
- **Trust boundaries:** browser ↔ app only. The VPN list is static data shipped in
  `server/vpns.js`; nothing is fetched from VPN providers.
- **Data touched:** `settings` (two new non-secret keys). The 2.0 `nordCountries` row is read
  once to work out the new values and left in place (read-only migration, safe on downgrade).
- **Abuse cases:** prototype keys or unknown ids as `vpnProvider`; oversized or malformed
  country lists; HTML in names reaching the page.
- **Mitigations:** `vpnProvider` must be one of a fixed allowlist (`VPN.IDS`, a `Set`);
  custom lists are capped at 250 entries and every entry must match `^[A-Z]{2}$`; the old
  `nordCountries` key is now refused (400). Dropdowns build the DOM with `textContent` only.
  Tests cover the 401 for `/api/vpns`, 400s for bad values, and the migration.

## Feature: new look (2.2)

- **Entry points:** four new static files (`/icons.js`, `/changelog.js`, `/theme-init.js`,
  `/fonts/geist-variable.woff2`), served from the fixed in-memory map like the others; no new API.
- **Data touched:** browser `localStorage` only, for two per-device conveniences:
  `streamscout-theme` and `streamscout-seen-release`. Nothing sensitive is stored there.
- **Abuse cases:** script injection through icons or release notes; a theme script that needs
  `unsafe-inline`; path traversal via the new font path.
- **Mitigations:** icons are built with `createElementNS` from a fixed table, release notes are
  rendered with `textContent`; the theme bootstrap is an external file, so the CSP keeps
  `script-src 'self'`. Static paths are exact keys in a map (traversal gives 404, tested). The
  test page's data: icon is only accepted when it equals the page's own base64 SVG.


## Feature: shared UI kit (2.3)

- **Entry points:** the UI is now built with Vite into `web/dist` (an `index.html`, hashed files
  under `/assets/`, `theme-init.js`, the icon and a web manifest). At start the server reads that
  folder once into the same kind of fixed in-memory map of routes; no new API routes.
- **Data touched:** unchanged. Browser storage keeps the same two per-device keys plus
  `streamscout-sidebar` (sidebar open or closed).
- **Abuse cases:** HTML from TMDB data (titles, overviews, provider names) reaching the page;
  `javascript:` links from upstream data; path traversal through `/assets/`; a build step that
  pulls in unvetted packages.
- **Mitigations:** React renders all data as text (no `dangerouslySetInnerHTML` anywhere in the
  UI). Links from upstream data go through `safeHref` (https or our own paths only), images
  through `safeSrc` (our `/api/img` proxy, or image.tmdb.org on the test page). Static routes are
  exact keys in the map (traversal gives 404, tested). The CSP stays `script-src 'self'` (no inline
  scripts, tested). Front-end packages are the ones MyFinances already uses, at the same versions,
  as dev dependencies only: the runtime image still has one dependency (`hash-wasm`).

## Feature: recommendations, scores and languages (2.4)

- **Entry points:** `GET /api/home`, `GET/POST /api/feedback`, `DELETE /api/feedback/:type/:id`,
  `GET /api/extras/:type/:id`, all behind the session (tested: 401 without one). Two new optional
  write-only secrets (`omdbKey`, `saKey`), checked against their service before saving.
- **New outbound hosts:** `www.omdbapi.com` and `streaming-availability.p.rapidapi.com`, added to
  the SSRF-safe fetch allowlist; nothing else. Calls only happen when the user saved that key.
- **Data touched:** a `rec_feedback` table (title id, type, kind, name, genre ids) and `rec_shown`
  (day, title id), both wiped by "Delete all data". No personal data beyond viewing preferences.
- **Abuse cases:** injected ids or kinds in feedback; HTML in upstream titles; an IMDb id from TMDB
  used to build a URL; a key sent to the wrong host; quota exhaustion of the free plans.
- **Mitigations:** feedback is validated (type and kind allowlists, integer ids, genre ids capped);
  React renders text only; IMDb ids must match `^tt\d{5,10}$` before use (tested with a hostile
  value); each key goes only to its own base URL; OMDb answers are cached 7 days and Streaming
  Availability answers 24 hours; `/api/extras` and `/api/home` are rate limited.

## Keys from MyKeys (2.19.0)

- Asked for every minute at an address set by the package, in AES-256-GCM boxes under this app's own secret, so no other
  container can read or fake an answer. The copy is stored encrypted like an own key and never returned by a route.
- The app lets go of its own key only when MyKeys says it has it. While MyKeys answers, keys can't be changed here (409).
- A key arriving or leaving never changes which service is used. See `mykeys/docs/security/threat-model.md`.
