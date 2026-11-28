# StreamScout compliance map

Maps every rule in `CLAUDE.md` and every item in `SECURITY-BASELINE.md` to **done** (file + test),
**N/A** (reason) or **open** (owner). Tests live in `tests/security.test.js` (S) and
`tests/server.test.js` (F). Last updated: 2026-11-28, version 2.0.0.

## Open items (must be closed before release)

| # | Item | Rule | Owner | How to close |
|---|---|---|---|---|
| O-1 | The base image is pinned (node:24-alpine index digest, amd64 + arm64 verified). The app image is not pinned yet: `../umbrel-apps-streamscout/docker-compose.yml` has the placeholder `REPLACE_WITH_DIGEST_FROM_THE_BUILD_SUMMARY` until the first CI build on `main`. | U-03 | Owner | Copy the `tag@digest` from the "Build StreamScout" run summary into the compose file |
| O-2 | Not yet installed on a real Umbrel: install → setup → restart → update → data persists, on amd64 **and** arm64, with "Require Umbrel login" **off**; writes to `/data` as 1000:1000 after first start and restart. | U-08, DoD | Owner | Follow `.claude/skills/umbrel-test-app/SKILL.md` |
| O-3 | `npm run lint:apps -- umbrel-apps-streamscout --check-images` not run (needs the umbrel-apps repo and the real digest). | DoD | Owner | Run after O-1 |
| O-4 | Trivy image scan not run locally (no Docker in the build environment). Configured in CI to fail on High/Critical. | A03-3 | CI | First CI run |
| O-5 | OWASP ZAP baseline scan against the running app. | DoD | Owner | `docker run -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://<host>:3417` |
| O-6 | Human review of auth, file handling, compose/manifest and dependency changes. Label the PR `security-review`. | C-07 | Owner | Review before merge |
| O-7 | Type check: the code is plain JavaScript; no `tsc --checkJs` step yet. Lint (eslint, no suppressions) passes. | DoD | Owner / Claude | Add `typescript` dev dependency + JSDoc types in a follow-up PR |
| O-8 | `hash-wasm` download count not recorded: the npm stats API was unreachable from the build environment. Name, maintainers (2), licence (MIT), zero dependencies and last publish (2026-11) were verified on the registry. | C-03 | Owner | Check npmjs.com/package/hash-wasm and note the weekly downloads in the PR |
| O-10 | The standalone test page (`dist/streamscout-test.html`) has not been tried against the real TMDB API from a browser (no network access in the build environment). The TMDB Read Access Token is sent as an `Authorization` header, which needs TMDB to allow it cross-origin; if that fails, the short API key works as a query parameter. | — | Owner | Open the page, paste the key, search |
| O-9 | `node:sqlite` is marked experimental in Node 24 (no flag needed). Chosen to avoid a native dependency on arm64. | A03-2 | Owner | Re-check on each Node major; migrations are plain SQL, so moving to `better-sqlite3` is mechanical |

## CLAUDE.md

| Rule | Status | Where / evidence |
|---|---|---|
| C-01 Umbrel skills vendored | done | `.claude/skills/umbrel-{develop,package,test,update}-app/SKILL.md`; packaging follows them (field order, `storage.dataRoot`, `app_proxy`, bind mounts) |
| C-02 Threat note per feature | done | `docs/security/threat-model.md` |
| C-03 No invented dependencies | done (see O-8) | Runtime: `hash-wasm@4.13.0`. Dev: `eslint@10.16.0`, `@eslint/js@10.0.1`, `globals@17.14.0`, all checked on the npm registry |
| C-04 No weakened controls | done | No `eslint-disable`, `nosem`, gitleaks allowlist or skipped tests. Two scanner hits were fixed in code, not suppressed (control-character regexes → `server/text.js`; destructured requires) |
| C-05 No real secrets | done | `.env.example` placeholders only; test keys are fictional (`fake000…`, `fakekeyfakekey…`); the TMDB key is entered in the UI; gitleaks clean |
| C-06 External content is data | done | `server/core.js` validates every upstream field; S "hostile upstream data" |
| C-07 Human review | open (O-6) | |
| C-08 Small diffs | n/a for this rewrite | This is a one-off redesign; follow-ups should be one concern per PR |
| C-09 Security tests | done | S (23 tests), F (16 tests) |
| C-10 Definition of Done | partly | See bottom of this file |
| U-01 Runs outside Umbrel | done | `docker-compose.yml` (plain Docker); no Umbrel paths in `server/` |
| U-02 Browser-only setup | done | First-run account page, then "Connect TMDB" page; no env edits needed |
| U-03 Prebuilt, multi-arch, pinned | done in CI; digest open (O-1) | `.github/workflows/build.yml` builds amd64+arm64; `scripts/pin-images.sh` checks both arches before pinning |
| U-04 Bind mounts under data/ | done | `${APP_DATA_DIR}/data:/data` only; `data/.gitkeep` committed |
| U-05 app_proxy, auth on | done | No `PROXY_AUTH_ADD`, no whitelist |
| U-06 Own authentication | done | `server/security/auth.js`; S tests run without any Umbrel layer |
| U-07 No socket/privileged/host net | done | Compose files |
| U-08 Non-root, writes verified | done in tests; real install open (O-2) | `user: "1000:1000"`, Dockerfile `USER 1000:1000`; F "persists across a restart" |
| U-09 derive_entropy per secret | done | `exports.sh`: `${app_entropy_identifier}-secret-key` → `SECRET_KEY` |
| U-10 Hostile Docker network | done | No unauthenticated admin surface; only `/health`, static files and 4 auth routes are public |
| U-11 Automatic migrations | done | `server/db.js` (versioned, in a transaction, `IF NOT EXISTS`); F "migrations are idempotent" |
| U-12 Hardened container | done | `read_only`, `tmpfs: /tmp`, `cap_drop: [ALL]`, `no-new-privileges`, `mem_limit: 256m`, `cpus: 1.0` |
| U-13 HTTP and HTTPS, no CORS | done | No hard-coded URL; HSTS and `Secure` only over https (S "cookie flags"); no CORS headers (S "security headers") |
| U-14 /health without secrets | done | `{ok:true}`; S "/health" |
| U-15 backupIgnore only rebuildable | done | `data/cache/*` (image cache) only |
| A01-1 Deny by default | done | `server/app.js` `PUBLIC_API`; S "every private route returns 401", "public API list" |
| A01-2 Per-object checks | done | Session revoke checks owner, else 404; S "unknown ID returns 404" |
| A01-3 Central authorization | done | One check in the request pipeline (`server/app.js`) |
| A01-4 SSRF | done | `server/security/safefetch.js`; S "SSRF" (2 tests), "image proxy refuses" |
| A01-5 CSRF | done | `csrfOk` in `server/security/http.js` + `SameSite=Strict`; S "another origin… 403" |
| A01-6 Path traversal | done | Static files from a fixed map; image cache uses sha256 names and checks the directory; TMDB image paths are pattern-checked |
| A02-1 Production defaults | done | No debug routes, no stack traces to clients, no directory listing |
| A02-2 Security headers | done | `server/security/http.js`; S "security headers" |
| A02-3 No default credentials | done | `defaultUsername/defaultPassword: ""` |
| A02-4 Config validated | done | `server/config.js`; F "bad configuration is refused" |
| A03-1 Lockfile, frozen install | done | `package-lock.json`; CI `npm ci` |
| A03-2 Minimal dependencies | done | One runtime dependency (Argon2id); everything else is Node's standard library |
| A03-3 Dependency + image scan | done (trivy run open, O-4) | CI: `npm audit --audit-level=high`, semgrep, gitleaks, trivy |
| A03-4 Base image pinned, minimal | done; digest open (O-1) | `node:24-alpine@sha256:…` |
| A03-5 SBOM, signing, Dependabot | done | CI: buildx SBOM + provenance, syft SBOM artifact, keyless cosign; `.github/dependabot.yml` (npm, Docker, Actions) |
| A03-6 Actions pinned, least privilege | done | All actions by commit SHA; `permissions: {}` at the top, per-job minimum; `publish` only on `push` |
| A04-1 Argon2id | done | m=19456, t=2, p=1, 16-byte salt; `server/security/passwords.js` |
| A04-2 AEAD at rest | done | AES-256-GCM, 16-byte tag enforced, HKDF-derived key; F "TMDB key is encrypted at rest" |
| A04-3 CSPRNG | done | Sessions 32 bytes, recovery codes 130 bits, request IDs, IVs from `crypto.randomBytes` |
| A04-4 Keys in data/ with 0600 | done | `SECRET_KEY` from Umbrel, else `/data/secret.key` 0600; F "files in /data are private" |
| A04-5 TLS verification on | done | `rejectUnauthorized: true` in `safefetch.js` |
| A04-6 Bitcoin keys | N/A | No wallets or seeds |
| A05-1 Parameterised SQL | done | All queries via `db.prepare(…)` with `?` |
| A05-2 No shell | done | No `child_process` |
| A05-3 No innerHTML | done | `web/ui.js` builds DOM with `textContent`; eslint bans `innerHTML`/`outerHTML`/`document.write`; S "HTML stays text" |
| A05-4 Server-side validation | done | `server/settings.js` schema, route parameter checks; S "bad input returns 400" |
| A05-5 No unsafe deserialisation | done | `JSON.parse` only; `Map`s and `Object.hasOwn` for external keys |
| A05-6 File uploads | N/A | No uploads. The image proxy applies the same rules to downloaded images (size cap, magic bytes, random names, outside web root) |
| A06-1 Threat note | done | `threat-model.md` |
| A06-2 Rate limiting | done | Login/recovery (progressive), setup, search, title, image, settings |
| A06-3 Resource limits | done | 1 MB bodies, page size ≤ 100, 20 s outbound timeout, 5 MB/2 MB response caps, 200 MB image cache, server timeouts |
| A06-4 Re-auth for critical actions | done | Change password, new recovery codes, delete all data; S "critical action … 401 reauth" |
| A07-1 Setup locks | done | S "setup … locked for good" |
| A07-2 Password policy | done | 12–128 chars, 10k common-password list, no composition rules; F "password policy" |
| A07-3 Session cookies | done | HttpOnly, SameSite=Strict, Path=/, Secure over https; rotation; server-side logout; 12 h idle / 30 d absolute; S tests |
| A07-4 Brute force | done | Per IP and per account; generic errors; S "delays… lock…", "login errors are generic" |
| A07-5 TOTP / passkeys | not built (SHOULD) | Same as My Finances today |
| A07-6 API tokens | N/A | The app has no API tokens |
| A07-7 Recovery without email | done | 10 one-time codes; S "recovery code unlocks…" |
| A08-1 Verify downloads | N/A | The app downloads no code, models or updates |
| A08-2 Webhooks | N/A | No webhooks |
| A08-3 Signed client state | N/A | No client-held state besides the opaque session token |
| A09-1 Security events | done | `server/security/log.js`; S "security events are recorded" |
| A09-2 No secrets in logs | done | Redaction by key name; S checks the password never appears |
| A09-3 Structured logs, CR/LF escaped | done | JSON lines to stdout; `escapeControl` |
| A09-4 Activity page | done | Settings → Security: events, devices, sign out other devices |
| A10-1 Fail closed | done | CSRF and auth refuse anything unclear; unknown routes need a session |
| A10-2 Generic errors | done | `errorHandler`; S "errors give a generic message and a request ID" |
| A10-3 Degraded state | done | Storage retried with backoff, `/health` 503 and API 503 "degraded" meanwhile; bad config exits with a clear message |
| A10-4 Transactions | done | Setup, recovery, password change, settings, migrations; WAL mode |
| L-01…L-04 LLM | N/A | No LLM |

## SECURITY-BASELINE.md items not covered above

| Item | Status | Where |
|---|---|---|
| §1 `.env.example` placeholders; fictional demo data | done | `.env.example`; test fixtures are made up |
| §2 One bind mount; `app_proxy`; no `PROXY_AUTH_ADD: "false"`; whitelist tested | done / N/A | No whitelist is used |
| §2 `scripts/pin-images.sh` | done | Checks both architectures before writing |
| §3 `umask 077` | done | `server/index.js` first line |
| §3 Clean shutdown closes the database | done | SIGTERM/SIGINT → server close → `db.close()` |
| §3 Secret key never in the image | done | `.dockerignore` excludes `data/`, `.env*` |
| §4 Sessions stored as sha256 only | done | `sessions.token_hash` |
| §4 Account locks after 10 failures; unlock by recovery code | done | S "delays… lock…" + "recovery code unlocks" |
| §5 Middleware order | done | requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler (`server/app.js`) |
| §5 Upload limit 16 MB | N/A | No uploads; 1 MB everywhere |
| §5 Lists paginated | done | Security events (`limit` ≤ 100, `page`); sessions capped at 100 |
| §5 Amounts in integer cents | N/A | No money |
| §5 No inline `<script>` | done | `web/index.html`; S checks the HTML. The standalone test page is a separate tool outside the image (see threat model) and uses inline scripts by design |
| §6 CSV/Excel formula escaping | N/A | No exports |
| §6 User regexes / ReDoS | N/A | No user-supplied patterns |
| §7 Security events table + stdout JSON | done | |
| §8 CI steps | done | npm ci, lint, tests, audit, semgrep, gitleaks, multi-arch build, trivy |
| §9 All listed tests | done | Wrong file type → 415 (S); CSV export N/A |

## Definition of Done status

| Check | Result (2026-11-28) |
|---|---|
| Threat note | done |
| Unit + integration tests incl. negative security tests | 39/39 pass |
| Lint, no new suppressions | eslint clean; type check open (O-7) |
| SAST | semgrep JavaScript + secrets rules (400 rules, run from a local copy of the registry rules): 0 findings |
| Secrets scan | gitleaks 8.30.1: no leaks |
| Dependency scan | `npm audit`: 0 vulnerabilities |
| Image scan | open (O-4) |
| `docker compose up` outside Umbrel | needs the published image (O-1) |
| Umbrel lint / install test / login off | open (O-2, O-3) |
| Headers verified | done (S + curl) ; ZAP open (O-5) |
| Release notes; versioned image + digest | `releaseNotes: ""` (new package); digest open (O-1) |
