# Security baseline for Alexandre's Umbrel apps

This is the "same as My Finances" checklist. Put it in each app's repo next to `CLAUDE.md`.
`CLAUDE.md` sets the rules. This file says how My Finances meets them, with the exact settings, so every app reaches the same level.
An app is "as secure as My Finances" when every **MUST** below is true and tested.
If something doesn't apply (for example, the app never fetches URLs), write "N/A, because …" in `docs/security/compliance.md` instead of skipping it silently.

Rule IDs in brackets refer to `CLAUDE.md`.

---

## 1. Repo setup (do this first)

- [ ] **MUST** `CLAUDE.md` is in the repo root and binding. Umbrel's official skills are vendored in `.claude/skills/` [C-01].
- [ ] **MUST** `docs/security/threat-model.md` exists, with one short section per feature: entry points, trust boundaries, data touched, abuse cases, mitigations [C-02, A06-1].
- [ ] **MUST** `docs/security/compliance.md` maps every CLAUDE.md rule to: done (with file and test), N/A (with reason), or open (with owner). Open items are listed at the top.
- [ ] **MUST** `.env.example` has placeholders only. No real values in code, tests, fixtures or screenshots [C-05].
- [ ] **MUST** Example and demo data is fictional. Never real bank files, IBANs, names, emails or amounts [C-05].
- [ ] **MUST** Lockfile committed. CI runs `npm ci` (or the language's frozen install) [A03-1].
- [ ] **MUST** Every dependency is checked on the registry before it's added (exists, maintained, right name). The check is written in the PR [C-03, A03-2].

## 2. Packaging (Umbrel)

**`docker-compose.yml`**
- [ ] **MUST** Image pinned as `ghcr.io/<user>/<app>:<version>@sha256:<index digest>`. No `latest`, no `build:` [U-03].
- [ ] **MUST** Multi-arch image (amd64 + arm64) [U-03].
- [ ] **MUST** `user: "1000:1000"` [U-08].
- [ ] **SHOULD** `read_only: true`, with `tmpfs: /tmp` [U-12].
- [ ] **SHOULD** `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]` [U-12].
- [ ] **SHOULD** Memory and CPU limits suited to a Pi. My Finances uses about 512 MB and 1 CPU [U-12].
- [ ] **MUST** One bind mount: `${APP_DATA_DIR}/data:/data`. No named volumes, no single-file mounts [U-04].
- [ ] **MUST NOT** Use the Docker socket, `privileged`, host networking or device mounts [U-07].
- [ ] **MUST** Web UI goes through `app_proxy` [U-05].
- [ ] **MUST NOT** Set `PROXY_AUTH_ADD: "false"` [U-05].
- [ ] **MUST** Any `PROXY_AUTH_WHITELIST` path is treated as public and covered by a test [U-05].

**`exports.sh`**
- [ ] **MUST** One `derive_entropy` per secret, each with its own label, for example `APP_<ID>_SECRET_KEY` [U-09].

**`umbrel-app.yml`**
- [ ] **MUST** Empty `defaultUsername` and `defaultPassword`, with the account created in the browser on first run [A02-3].
- [ ] **MUST** `backupIgnore` covers only rebuildable data, such as a logo cache. Never the database or keys [U-15].

**`app/docker-compose.yml`**
- [ ] **MUST** The same app runs outside Umbrel with plain Docker. No Umbrel paths in the app code [U-01].

**`scripts/pin-images.sh`**
- [ ] **SHOULD** Writes the digest from the CI build into the compose file.

## 3. Container and process

- [ ] **MUST** Base image minimal (`node:<ver>-alpine` or distroless) and pinned by digest [A03-4].
- [ ] **MUST** The process sets `umask 077`, so new files are readable by the app only.
- [ ] **MUST** Writes to `/data` are checked after the first start and after a restart [U-08].
- [ ] **MUST** Config is validated at startup. On a bad value, log a clear message and exit [A02-4].
- [ ] **MUST** Secret key comes from `SECRET_KEY` (Umbrel). Without Umbrel it's generated once into `/data/secret.key` with mode `0600`. Never in the image [A04-4].
- [ ] **MUST** Database migrations run automatically at start: idempotent, safe after a crash, and fine when versions are skipped [U-11].
- [ ] **MUST** Multi-step writes run in a transaction. SQLite uses WAL mode [A10-4].
- [ ] **MUST** Clean shutdown on SIGTERM closes the database.
- [ ] **SHOULD** `/health` returns `{ok:true}` only: no version, no paths [U-14].
- [ ] **MUST** Missing or slow dependencies show a visible degraded state instead of a crash loop [A10-3].

## 4. The app's own login

Umbrel's login is only a second layer, because owners can switch it off [U-06].

- [ ] **MUST** First-run "Create your account" page. The setup endpoint locks for good once an account exists [U-02, A07-1].
- [ ] **MUST** Passwords hashed with Argon2id: m=19456 KiB, t=2, p=1, 16-byte salt. My Finances uses `hash-wasm` [A04-1].
- [ ] **MUST** Password rules: 12 to 128 characters, any characters allowed, checked against a common-password list, no "must contain a symbol" rules [A07-2].
- [ ] **MUST** Session = 32 random bytes. Only its sha256 is stored in the database [A04-3].
- [ ] **MUST** Session cookie is `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` when the request came over https [A07-3].
- [ ] **MUST** Sessions are rotated at login and on password change [A07-3].
- [ ] **MUST** Sessions are deleted on the server at logout [A07-3].
- [ ] **MUST** Session timeouts: 12 h idle, 30 days absolute [A07-3].
- [ ] **MUST** "Sign out other devices" exists in Settings [A07-3].
- [ ] **MUST** Wrong-password delays per IP and per account: after 5 failures, wait 1 min, doubling up to 15 min. The account locks after 10 failures in a row [A07-4].
- [ ] **MUST** Login errors are generic, with no hint whether the username exists [A07-4].
- [ ] **MUST** 10 one-time recovery codes are shown once at setup and stored hashed. Recovery works without email [A07-7].
- [ ] **MUST** The password is asked again (within a 5-minute window) before critical actions: change password, delete all data, export everything, show recovery codes [A06-4].
- [ ] **SHOULD** Optional TOTP or passkey. Not built in My Finances yet [A07-5].
- [ ] **MUST** (if the app has API tokens) Tokens are scoped, revocable, shown once, stored hashed and listed in the UI [A07-6].

## 5. Every request

Middleware order, as in My Finances:

```
requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler
```

- [ ] **MUST** Deny by default. Every `/api/*` route needs a session unless it's on a short public list (`/health`, `/auth/setup`, `/auth/login`, `/auth/recover`, `/auth/status`). That list is tested [A01-1, A01-3].
- [ ] **MUST** CSRF check on every POST, PUT, PATCH and DELETE. `Sec-Fetch-Site: same-origin` passes. Otherwise `Origin` must match `Host` or `X-Forwarded-Host`. Anything missing or unclear is refused [A01-5, A10-1].
- [ ] **MUST** Each object loaded by an ID from the request is checked to belong to the user. With one user, still check that the ID exists and return 404 [A01-2].
- [ ] **MUST** Request body limit: 16 MB for uploads, 1 MB elsewhere [A06-3].
- [ ] **MUST** Rate limits on login, recovery, import, export and any expensive or outbound endpoint [A06-2].
- [ ] **MUST** Lists are paginated with a maximum page size [A06-3].
- [ ] **MUST** Input is checked on the server: type, length, range and allowed values. Amounts are integer cents [A05-4].
- [ ] **MUST** Errors send the client a generic message plus a request ID. Details go to the log only [A10-2].

**Security headers on every response** [A02-2]:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self';
  form-action 'self'; object-src 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: same-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Cross-Origin-Opener-Policy: same-origin
Strict-Transport-Security: max-age=31536000   (only when served over https)
```

- [ ] **MUST** No inline `<script>`. Small boot scripts (such as the theme) live in their own `.js` file.
- [ ] **MUST** No CORS headers. Never `*` [U-13].
- [ ] **MUST** Works on any host or IP over both http and https. No public URL hard-coded [U-13].

## 6. Data and files

- [ ] **MUST** Queries through the ORM or parameterised SQL only. No string-built SQL or shell commands [A05-1, A05-2].
- [ ] **MUST** No `dangerouslySetInnerHTML` or `innerHTML` with user data [A05-3].
- [ ] **MUST** Uploads [A05-6]:
  - a size limit;
  - type checked by content (magic bytes, or "is this really text" for CSV);
  - a random server-side name;
  - stored under `/data`, outside the web root;
  - never executed.
- [ ] **MUST** File paths are resolved and must stay inside `/data` [A01-6].
- [ ] **MUST** CSV and Excel exports prefix cells starting with `= + - @` or tab/CR with `'`, to block formula injection.
- [ ] **MUST** No `eval`, no `new Function`, no unsafe deserialisation. Look-ups on user-supplied keys use `Object.hasOwn` [A05-5].
- [ ] **MUST** User-written patterns or regexes are escaped (or run with a time limit), to block ReDoS.
- [ ] **MUST** Extra-sensitive settings are encrypted at rest with AES-256-GCM, using a key derived from the secret key [A04-2].
- [ ] **MUST** (if the app fetches URLs) Fetches are SSRF-safe [A01-4]:
  - http/https only, on ports 80 and 443;
  - the address is checked after DNS resolution and pinned for the connection;
  - private, loopback, link-local, metadata and Docker ranges are blocked;
  - each redirect is re-checked;
  - a timeout and a size cap;
  - TLS verification on.
  See `server/src/logos.ts` [A04-5].
- [ ] **MUST** (if the app downloads code, models or updates) Checksum or signature checked before use [A08-1].
- [ ] **MUST** (if the app receives webhooks) HMAC plus a timestamp check [A08-2].

## 7. Logging

- [ ] **MUST** Security events go to a `security_events` table and to stdout as JSON [A09-1, A09-3]:
  - events: login ok or failed, lockout, logout, password change, recovery-code use, setup, settings changes, deletes and exports, CSRF or auth refusals;
  - each with time, IP, request ID and event name.
- [ ] **MUST** Log redaction: never passwords, cookies, tokens, keys, file contents, IBANs or amounts. CR/LF escaped [A09-2, A09-3].
- [ ] **SHOULD** Settings → Security shows recent events, active sessions and "sign out other devices" [A09-4].

## 8. CI and supply chain

`.github/workflows/build.yml`:

- [ ] **MUST** Actions pinned by commit SHA [A03-6].
- [ ] **MUST** `permissions:` minimal per job [A03-6].
- [ ] **MUST** No secrets exposed to fork PRs [A03-6].
- [ ] **MUST** Steps [A03-3]:
  - `npm ci`;
  - tests;
  - `npm audit --audit-level=high` (fails the build);
  - semgrep;
  - gitleaks;
  - multi-arch build;
  - trivy image scan (fails on High/Critical).
- [ ] **SHOULD** SBOM (syft), provenance and cosign signature per release [A03-5].
- [ ] **SHOULD** `.github/dependabot.yml` covers npm, Docker and Actions [A03-5].

## 9. Tests

These must exist and pass [C-09]. In My Finances: `tests/security.test.ts` and `tests/server.test.ts`.

- [ ] **MUST** Every private route returns **401** without a session (a loop over the route list).
- [ ] **MUST** A state-changing request from another origin, or without Origin/Sec-Fetch-Site, returns **403**.
- [ ] **MUST** An oversized body returns **413**.
- [ ] **MUST** A wrong file type returns **400 or 415**.
- [ ] **MUST** Bad input (wrong types, too long, out of range) returns **400**.
- [ ] **MUST** An unknown ID returns **404**.
- [ ] **MUST** Setup a second time returns **403/409**.
- [ ] **MUST** Lockout kicks in after repeated wrong passwords, and the error doesn't reveal whether the user exists.
- [ ] **MUST** A critical action without a recent password returns **401 "reauth"**.
- [ ] **MUST** Logout makes the old cookie useless.
- [ ] **MUST** The CSP header is present and has no `unsafe-inline` in `script-src`.
- [ ] **MUST** SSRF: private, loopback and metadata addresses and redirects to them are refused (if the app fetches URLs).
- [ ] **MUST** A CSV export starting with `=` comes out escaped.

## 10. Done means

- [ ] All of the above are ticked or marked N/A with a reason, in `compliance.md`.
- [ ] Tests green, `npm audit` has no High, gitleaks clean, semgrep clean, trivy clean.
- [ ] Installed on a real Umbrel (amd64 and arm64), started, restarted, updated from the previous version, and tested with "Require Umbrel login" **off**.
- [ ] A ZAP baseline scan against the running app with no High findings.
- [ ] A person has reviewed the auth, file and compose changes [C-07].

---

### How to use this with Claude on another app

Give Claude both files and say:

> "This app must meet CLAUDE.md and SECURITY-BASELINE.md. First write docs/security/compliance.md showing which items pass, fail or are N/A today, then fix the failures one area at a time, with tests."

My Finances has working code for each piece to copy:

| Piece | File |
|---|---|
| Login, sessions, lockout, recovery codes | `server/src/security/auth.ts`, `passwords.ts` |
| Headers, CSRF guard | `server/src/security/http.ts` |
| Security event log with redaction | `server/src/security/log.ts` |
| Rate limiter | `server/src/security/ratelimit.ts` |
| Upload content checks | `server/src/security/uploads.ts` |
| Secret key and AES-GCM | `server/src/security/crypto.ts` |
| SSRF-safe fetch | `server/src/logos.ts` |
| Login screens and re-auth dialog | `web/src/lib/auth.tsx` |
