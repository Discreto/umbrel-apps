# CLAUDE.md compliance: MyFinances 0.6.0

Status of every rule in [CLAUDE.md](../../CLAUDE.md) for the MyFinances app (`app/`, `umbrel-apps-myfinances/`).
**Done** · **Partly** (what's missing is said) · **Open** (needs a step or decision from you) · **N/A** (doesn't apply, with the reason).
The Taxes section is built from `dutch-tax/` as a module inside MyFinances and is covered below; there is no separate tax app.

## 0. How Claude works here
| Rule | Status | Notes |
|---|---|---|
| C-01 Umbrel skills | Done | Vendored in `.claude/skills/` (commit in `UPSTREAM_COMMIT`); package follows `umbrel-package-app` |
| C-02 Threat note | Done | [threat-model.md](threat-model.md), one note per feature plus STRIDE |
| C-03 No invented dependencies | Done | One new package: `hash-wasm` 4.13.0 (npm, MIT, maintained by its authors on GitHub `Daninet/hash-wasm`, updated Nov 2026, long-established Argon2 implementation). Weekly download counts couldn't be fetched from here (npm stats API blocked) |
| C-04 No weakened controls | Done | No suppressions added; type check and tests strict |
| C-05 No secrets in code | Done | `app/.env.example` with empty placeholders; gitleaks clean |
| C-06 External content is data | Done | Uploaded files, bank data and the tax module's model output are treated as data |
| C-07 Security review | Open | This change touches auth, sessions, crypto, uploads, compose and dependencies: label it `security-review` and have a person review it before merging |
| C-08 Small diffs | Partly | Delivered as one change; split per section when you commit if you want reviewable PRs |
| C-09 Negative tests | Done | `tests/security.test.ts`: 401, 403 (CSRF, re-auth), 409, 413, 400, 429, lockout, timeouts, SSRF, uploads |
| C-10 Definition of Done | Partly | See the checklist at the end |

## 1. Architecture & runtime
| Rule | Status | Notes |
|---|---|---|
| U-01 Runs outside Umbrel | Done | `app/docker-compose.yml` (`docker compose up --build`); no Umbrel names in app code. Built server run and checked over HTTP here; Docker itself not available here |
| U-02 Browser-only setup | Done | Create-account page, then the setup wizard |
| U-03 Pinned multi-arch images | Open | CI builds amd64+arm64 and prints `tag@sha256:…`; paste it into the compose file (or run `scripts/pin-images.sh <version>`). No `latest`, no `build:` in the package |
| U-04 Bind mounts under data/ | Done | `${APP_DATA_DIR}/data:/data`, directory mount only |
| U-05 app_proxy, Umbrel auth on | Done | No `PROXY_AUTH_ADD`, no whitelist |
| U-06 Own authentication | Done | Argon2id password, sessions, recovery codes; every `/api` route except `health`, `auth/status`, `setup`, `login`, `recover`, `owner-reset/start|finish` needs a session |
| U-07 No host privileges | Done | No socket, privileged, host network, devices or capabilities |
| U-08 Non-root | Partly | `user: "1000:1000"`, umask 077. Writing after first start and restart not yet verified in a container |
| U-09 derive_entropy secrets | Done | `exports.sh` → `SECRET_KEY` (64 hex); outside Umbrel `data/secret.key` (0600) |
| U-10 Hostile Docker network | Done | No internal services; the API requires a session |
| U-11 Migrations | Done | Drizzle migrations recorded in `__migrations`, applied in order on start, idempotent |
| U-12 Hardening | Done | `read_only`, tmpfs `/tmp`, `cap_drop: ALL`, `no-new-privileges`, 512 MB, 1.5 CPU, 200 pids; npm removed from the runtime image |
| U-13 HTTP and HTTPS, any host | Done | No fixed URLs; Secure cookie and HSTS only over HTTPS; no CORS |
| U-14 Health endpoint | Done | `/api/health` → `{"ok":true}`; no widgets |
| U-15 backupIgnore | Done | Only `data/logos/*` (re-downloadable) |

## 2–11. OWASP
| Rule | Status | Notes |
|---|---|---|
| A01-1/2/3 Deny by default, central check | Done | One middleware (`security/auth.ts`); single household account, so no cross-user objects |
| A01-4 SSRF | Done | `logos.ts`: public host names only, every DNS answer checked, connection pinned, redirects re-checked, ports 80/443 |
| A01-5 CSRF | Done | SameSite=Strict + Sec-Fetch-Site / Origin check, fail closed |
| A01-6 Path traversal | Done | Logo cache path checked inside its folder; static files served by `@hono/node-server` 2.x (fixed double-decoding) |
| A02-1 Production defaults | Done | No debug, generic errors, no directory listing |
| A02-2 Security headers | Done | CSP without `unsafe-inline` scripts (theme script moved to a file), nosniff, Referrer-Policy, frame-ancestors, Permissions-Policy, HSTS over HTTPS |
| A02-3 No default credentials | Done | Empty `defaultUsername/defaultPassword`; first-run account creation |
| A02-4 Config validated | Done | PORT, DATA_DIR writable, SECRET_KEY format; clear log line and exit |
| A03-1 Lockfiles | Done | `package-lock.json`; CI uses `npm ci` |
| A03-2 Minimal dependencies | Done | Only `hash-wasm` added (Argon2id that also runs in the browser preview) |
| A03-3 Dependency + image scan | Partly | `npm audit --audit-level=high` clean after upgrading drizzle-orm, @hono/node-server, fast-xml-parser, vite 8, vitest 5, esbuild. 4 moderate left in `drizzle-kit` (dev-only tool, dev-server issue). Trivy runs in CI, not here |
| A03-4 Base image by digest | Open | Docker Hub isn't reachable from here; run `scripts/pin-images.sh` once, Dependabot keeps it current |
| A03-5 SBOM, signing, Dependabot | Done | SBOM + provenance attestations, keyless cosign signature, `.github/dependabot.yml` |
| A03-6 Actions pinned, least privilege | Done | Both workflows pinned by commit SHA; per-job permissions; image job doesn't run for pull requests |
| A04-1 Argon2id | Done | m=19 MiB, t=2, p=1 |
| A04-2 Vetted crypto | Done | Web Crypto AES-256-GCM; hash-wasm Argon2id |
| A04-3 CSPRNG | Done | 256-bit session tokens, 128-bit recovery codes |
| A04-4 Keys | Done | derive_entropy or `data/secret.key` 0600 |
| A04-5 TLS verification | Done | Never disabled |
| A04-6 Bitcoin keys | N/A | No keys or seeds |
| A05-1 Parameterized queries | Done | Drizzle ORM and `sql` templates |
| A05-2 No shell | Done | No subprocesses |
| A05-3 Output encoding | Done | React escaping. `dangerouslySetInnerHTML` only for the app's own bundled icon SVGs (constants, never user data) |
| A05-4 Server-side validation | Partly | Cents, dates, ids, settings, lengths validated; not every route uses a formal schema library |
| A05-5 Deserialization | Done | JSON only; XML parsed without entity expansion risk |
| A05-6 Uploads | Done | Size limits, content checks by magic bytes, nothing stored on the web root or executed; tax documents stored as database blobs under server-chosen ids |
| A06-1 Threat notes | Done | See C-02 |
| A06-2 Rate limiting | Done | Sign-in/setup/recovery/confirm, import, rules, export, logos, tax extraction |
| A06-3 Resource limits | Done | 16 MB body limit, 10 MB bank files, 15 MB documents, 500 rows per page, 6 s logo timeout |
| A06-4 Re-auth for destructive actions | Done | Removing example data; password change and new recovery codes need the password |
| A07-1 First-run admin | Done | Setup locks once the account exists |
| A07-2 Password policy | Done | 8–128 characters, any characters, common-password list (SecLists top 10k, 8+ characters), no composition rules |
| A07-3 Sessions | Done | HttpOnly, SameSite=Strict, Secure over HTTPS, rotation on sign-in and password change, server-side logout, 12 h idle / 30 days absolute |
| A07-4 Brute force | Done | Progressive lockout per IP and for the account, generic messages |
| A07-5 2FA / passkeys | Open | Not built (SHOULD). Umbrel's own 2FA protects the route when Umbrel login is on |
| A07-6 API tokens | N/A | No companion clients |
| A07-7 Recovery without email | Done | 10 single-use recovery codes, regenerable in Settings; owner reset by creating a named folder in the data folder (Umbrel Files) when the codes are lost too |
| A08-1 Integrity of downloads | N/A | Nothing downloaded is executed (logos are images, checked by magic bytes) |
| A08-2 Webhooks | N/A | None |
| A08-3 Client-held state | Done | Opaque session token only; no JWTs |
| A09-1 Security events | Done | Sign-ins, failures, lockouts, denials, settings, exports, deletions, tax key and document events |
| A09-2 No secrets in logs | Done | Redaction filter; tests assert passwords and cookies never appear |
| A09-3 Structured logs | Done | JSON lines on stdout; JSON escaping prevents log injection |
| A09-4 Activity page | Done | Settings → Security → Activity |
| A10-1 Fail closed | Done | Session check errors deny; CSRF without origin info denies |
| A10-2 Generic errors | Done | Global handler; details in logs only |
| A10-3 Degraded dependencies | Partly | Logo and Anthropic failures are handled; disk-full shows a generic error rather than a dedicated status |
| A10-4 Transactions, power loss | Done | Writes in transactions, SQLite WAL with busy timeout, clean shutdown on SIGTERM |
| L-01–L-04 LLM | Partly | Tax module: model output only fills figures the user reviews; key encrypted and never sent to the browser; extraction rate-limited (10 per 10 min). Prompt-injection defences inside the module itself are the module's responsibility and weren't reviewed here |

## Definition of Done (this release)
| Check | Result |
|---|---|
| Threat note | Done |
| Unit + integration tests incl. negative security tests | 76 passing |
| Type check, no new suppressions | Passing |
| SAST | semgrep with the open `semgrep-rules` JavaScript/TypeScript/secrets rules (semgrep.dev's `p/owasp-top-ten` pack isn't reachable from here; CI runs it). Two findings fixed (export key lookup, raw regex rules); remaining findings are React props spreading in shadcn components, translation hints, and bounded regexes on capped input |
| Secrets scan | gitleaks 8.30.1: no leaks |
| Dependency scan | `npm audit --audit-level=high`: clean; image scan (trivy) runs in CI |
| `docker compose up` outside Umbrel | Not run here (no Docker); the built server was run and tested over HTTP |
| Umbrel lint | `lint:apps`: 0 errors once the digest is filled in (1 expected error until then); warnings: `security_opt` (justified: no-new-privileges) and committed gallery/icon (needed by a community store) |
| Umbrel test on amd64 and arm64 | Not done: needs your Umbrel |
| Works with "Require Umbrel login" off | App auth tested; to confirm on the device |
| Security headers, ZAP baseline | Headers verified with curl; ZAP not run |
| Release notes, versioned tag + digest | Release notes done; digest after the CI build |
