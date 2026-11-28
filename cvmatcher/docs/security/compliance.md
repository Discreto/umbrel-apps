# Compliance: CLAUDE.md and SECURITY-BASELINE.md

Status as of 2026-11-28, version 1.0.0. Done = implemented and tested (test file named). N/A = doesn't apply, with the reason. Open = still to do, with an owner.

## Open items (do these before the first release)

| # | Item | Rule | Owner | Why it's open |
|---|---|---|---|---|
| O-1 | Pin the Node base image digest: run `scripts/pin-base-image.sh` | A03-4 | Alexandre | The build machine could not reach Docker Hub. The Dockerfile has an all-zero placeholder, and CI (`scripts/check-pins.sh base`) refuses to build until it is replaced. |
| O-2 | Replace `OWNER` with your GitHub user (manifest, both compose files), tag `v1.0.0`, and commit the digest CI prints (`scripts/pin-images.sh`) | U-03 | Alexandre | The image has not been built or published yet. The compose files carry placeholder digests on purpose, so nothing installs by accident. |
| O-3 | Run `npm run lint:apps -- cv-matcher --check-images` in umbrel-apps | §12 | Alexandre | Running the downloaded linter was blocked in the build environment. The package was checked by hand against the umbrel-package-app skill instead. |
| O-4 | Umbrel test on amd64 **and** arm64: install → first-run → upload → assess → sign off → restart → update → data persists. Also test with "Require Umbrel login" **off** | §12, U-06, baseline §10 | Alexandre | Needs real devices. The same flow (setup → upload → restart → data persists → setup locked, plus SIGTERM, degraded mode and file modes) was run against the production build with Node, without Docker. |
| O-5 | trivy image scan, `docker compose up` with `app/docker-compose.yml`, `curl -I` against the container | A03-3, U-01 | CI / Alexandre | No image could be built in the build environment (registry blocked). CI runs trivy on every PR and release. Headers were checked with `curl -I` against the Node build. |
| O-6 | OWASP ZAP baseline scan against the running app, no High findings | §12, baseline §10 | Alexandre | Needs the running container. |
| O-7 | Human review of auth, file handling, crypto, compose and manifest. Label the PR `security-review` | C-07 | A reviewer (not the author) | Required by policy. Can't be done by Claude. |
| O-8 | One real assessment with your Anthropic key; check that quotes and highlighting look right | L-01 | Alexandre | Tests use a fake AI client. The real API call path (`server/src/ai/client.ts`) has not been exercised against api.anthropic.com. |
| O-9 | Privacy and legal: privacy notice to candidates, lawful basis, DPA with Anthropic. Note that CV screening is high-risk under the EU AI Act | — | Alexandre | Organisational, not code. See threat-model.md, "Residual risks". |
| O-10 | Weekly download counts for dependencies | C-03 | Alexandre | api.npmjs.org was not reachable. All other checks passed (see below). |

## 0. How Claude works in this repo

| Rule | Status | Where |
|---|---|---|
| C-01 Umbrel skills vendored | Done | `.claude/skills/umbrel-{develop,package,test,update}-app`, `.claude/skills/VENDORED_FROM.txt` (umbrel-apps commit 44be2b0) |
| C-02 Threat note per feature | Done | `docs/security/threat-model.md` |
| C-03 Dependencies checked on the registry | Done (except O-10) | Table below |
| C-04 No weakened controls | Done | No `eslint-disable`, `@ts-ignore`, `nosemgrep` or `--no-verify`. semgrep findings are explained below, not suppressed. |
| C-05 No real secrets; fictional data | Done | `.env.example` has placeholders. Fixtures use `example.invalid` and fictional names and companies. gitleaks clean. |
| C-06 External content is data | Done | CV and posting text are wrapped and neutralised in prompts (`server/src/ai/assess.ts`). Nothing from the vendored repos was executed. |
| C-07 security-review by a human | Open (O-7) | |
| C-08 Small diffs | N/A for the initial version: this is the first commit. Applies to later changes. | |
| C-09 Negative security tests | Done | `tests/security.test.ts`, `tests/server.test.ts` (52 tests) |
| C-10 Definition of Done | Partly. See §12 below. | |

**Dependency check (C-03).** All are canonical names with their official repositories, maintained (published within the last 3 months), and `npm audit` reports 0 vulnerabilities.

| Package | Version | Why it's needed | Repo |
|---|---|---|---|
| express | 5.3.0 | HTTP server | expressjs/express |
| hash-wasm | 4.13.0 | Argon2id without native builds (same as My Finances) | Daninet/hash-wasm |
| mammoth | 1.13.0 | .docx → text | mwilliamson/mammoth.js |
| pdfjs-dist | 6.5.438 | PDF → text (Mozilla) | mozilla/pdf.js |
| zod | 4.6.7 | Schema validation for input, config and AI output | colinhacks/zod |
| react, react-dom (dev, bundled) | 19.3.1 | UI | react/react |
| vite, @vitejs/plugin-react, typescript, tsx, vitest, @types/* (dev) | see package.json | Build and test | official repos |

SQLite is Node's built-in `node:sqlite`, so there's no native dependency and the image builds the same on amd64 and arm64. The AI client uses `fetch`, so there's no SDK dependency.

## 1. Umbrel

| Rule | Status | Where / test |
|---|---|---|
| U-01 Runs outside Umbrel | Done (container run is O-5) | `app/docker-compose.yml`. No Umbrel paths in `server/`. Ran with plain Node. |
| U-02 Browser-only setup | Done | `web/src/lib/auth.tsx` (Setup). Test: "setup a second time returns 409" |
| U-03 Prebuilt multi-arch image, pinned | Open (O-1, O-2) | `.github/workflows/build.yml` builds amd64 + arm64. `scripts/pin-images.sh`, `scripts/check-pins.sh` |
| U-04 One bind mount under data/ | Done | `${APP_DATA_DIR}/data:/data`, with `data/.gitkeep` committed |
| U-05 app_proxy, auth on | Done | No `PROXY_AUTH_ADD`, no whitelist, so no public paths |
| U-06 Own authentication | Done | All of §4. Test loop: every private route returns 401 |
| U-07 No socket, privileged, host network or devices | Done | Compose files |
| U-08 Non-root, writes verified | Done (Umbrel run is O-4) | `user: "1000:1000"`, image `USER 1000:1000`. Writes after first start and restart verified with the Node build. |
| U-09 derive_entropy per secret | Done | `exports.sh`: `APP_UMBREL_APPS_CVMATCHER_SECRET_KEY` (label `…-secret-key`). Subkeys come from HKDF with a purpose label. |
| U-10 Shared network hostile | Done | No sidecars. Every route except `/health` needs a session. |
| U-11 Migrations | Done | `server/src/db.ts` (append-only, one transaction each). Test: "migrations are idempotent" |
| U-12 Hardening | Done | `read_only`, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges`, 512 MB, 1 CPU, `pids_limit: 200` |
| U-13 HTTP and HTTPS on any host; no CORS | Done | No CORS headers. Origin is checked against Host / X-Forwarded-Host. Secure cookie and HSTS only when the request is https. |
| U-14 /health minimal | Done | Test: "health says only ok". No widget (no non-sensitive summary worth showing). |
| U-15 backupIgnore | N/A: nothing in `/data` is rebuildable. The database, uploads and secret.key must all be backed up. | |

## 2–11. OWASP

| Rule | Status | Where / test |
|---|---|---|
| A01-1/3 Deny by default, one middleware | Done | `requireSession` in `server/src/security/auth.ts`, with a public list of `/health`, `/api/auth/{setup,login,recover,status}`. Tests: "every private route returns 401…", "the public route list is exactly the expected set" |
| A01-2 Per-object checks | Done (single user) | Each ID is looked up and returns 404 if missing. Test: "an unknown or malformed id returns 404". With more users, add ownership columns. |
| A01-4 SSRF | N/A: the app fetches no user-supplied URLs. The only outbound host is fixed by config (`AI_API_BASE` enum: `https://api.anthropic.com`). | |
| A01-5 CSRF | Done | `csrfGuard` in `server/src/security/http.ts`. 4 CSRF tests |
| A01-6 Path traversal | Done | `safePath()` in `server/src/security/uploads.ts`. Test: "file paths cannot escape the data folder" |
| A02-1 Production defaults | Done | No stack traces, no directory listing, `x-powered-by` off, no sample consoles |
| A02-2 Headers | Done | Exactly the baseline CSP plus nosniff, Referrer-Policy, Permissions-Policy, COOP, CORP. HSTS only over https. Test: "sends a CSP without unsafe-inline scripts…" Also checked with `curl -I`. |
| A02-3 No default credentials | Done | `defaultUsername: ""`, `defaultPassword: ""` |
| A02-4 Config validated | Done | `server/src/config.ts` (zod). Bad values print a clear message and exit 1 (checked by hand). |
| A03-1 Lockfile, frozen install | Done | `package-lock.json`, `npm ci` in CI and the Dockerfile |
| A03-2 Minimal dependencies | Done | 5 runtime dependencies, listed above |
| A03-3 Dependency and image scan | Done in CI. `npm audit`: 0 vulnerabilities. trivy is O-5. | `build.yml` |
| A03-4 Base image pinned, minimal | Open (O-1) | `node:22-alpine`. npm and corepack are removed from the runtime image. |
| A03-5 SBOM, signing, Dependabot | Done in CI | syft SBOM, BuildKit provenance and SBOM, cosign keyless signing, `.github/dependabot.yml` (npm, docker, actions) |
| A03-6 Actions pinned by SHA, least privilege, no fork secrets | Done | `permissions: {}` at the top with per-job grants. `pull_request` only. `persist-credentials: false` |
| A04-1 Argon2id | Done | m=19456, t=2, p=1, 16-byte salt (`passwords.ts`). Test: "stores Argon2id hashes…" |
| A04-2 AEAD at rest | Done | AES-256-GCM, 12-byte IV, 16-byte tag, AAD per setting (`crypto.ts`). Test: "stores the AI API key encrypted…" |
| A04-3 CSPRNG ≥ 128 bits | Done | 32-byte session tokens, UUIDv4 IDs, 128-bit file names |
| A04-4 Keys in data with 0600, never in the image | Done | Test: "creates secret.key with mode 0600" |
| A04-5 TLS verification on | Done | Node `fetch` defaults. Nothing disables it. |
| A04-6 Bitcoin keys | N/A: no wallets or keys | |
| A05-1/2 Parameterised SQL, no shell | Done | Only `prepare(...).run/get/all` with `?`. No `child_process`. |
| A05-3 No innerHTML | Done | No `innerHTML` or `dangerouslySetInnerHTML`. CV highlights are React text nodes and `<mark>`. |
| A05-4 Server-side validation | Done | zod `.strict()` schemas on every body. Test: "bad input returns 400" |
| A05-5 No unsafe deserialisation | Done | `JSON.parse` only. No `eval` or `new Function`. AI output validated with zod. |
| A05-6 Uploads | Done | Tests: oversized → 413, wrong type → 415, zip bomb refused, "serves stored CVs only as downloads" |
| A06-1 Threat note | Done | `threat-model.md` |
| A06-2 Rate limits | Done | login 20/min, recover 5/15 min, setup 10/min, upload 60/10 min, AI 60/h, AI-key test 10/h, CSV export 20/10 min, full export 5/10 min |
| A06-3 Resource limits | Done | Body 1 MB (JSON) / 16 MB (upload), pages max 100, AI timeout 120 s with a 2 MB response cap, PDF ≤ 40 pages, ≤ 60,000 characters. Test: "paginates lists with a maximum page size" |
| A06-4 Re-auth for critical actions | Done | Password change (needs the current password), delete all, export all, CSV export, new recovery codes, AI key change. Test: "a critical action without a recent password returns 401 reauth" |
| A07-1 First-run setup locks | Done | Test: "setup a second time returns 409" |
| A07-2 Password policy | Done | 12–128 characters, common-password list, no composition rules. Test: "enforces the password policy" |
| A07-3 Cookies and sessions | Done | Tests: cookie attributes, rotation at login, logout, idle expiry, password change rotation, "signs out other devices" |
| A07-4 Brute force | Done | Tests: throttling after 5 failures, lockout after 10 |
| A07-5 TOTP and passkeys | Not built (SHOULD) | Same as My Finances. Umbrel login with Umbrel 2FA covers most installs. |
| A07-6 API tokens | N/A: no companion clients or tokens | |
| A07-7 Recovery without email | Done | Test: "gives 10 recovery codes once…", "…a recovery code unlocks it" |
| A08-1 Integrity of downloads | N/A: the app downloads no code, models or updates | |
| A08-2 Webhooks | N/A: no webhooks | |
| A08-3 Client-held state signed | N/A: there is no client-held state, only an opaque session token | |
| A09-1/3 Security events | Done | `security_events` table plus JSON on stdout. Test: "records security events with time, ip, request id and name" |
| A09-2 Redaction | Done | Test: "redacts secrets and personal data from logs and escapes CR/LF" |
| A09-4 Activity page | Done | Settings → Security activity, signed-in devices, sign out other devices |
| A10-1 Fail closed | Done | Missing or unclear Origin is refused. Auth errors deny. |
| A10-2 Generic errors with a request ID | Done | Test: "errors carry a generic message and a request id" |
| A10-3 Degraded state | Done | 503 page and JSON with automatic retry, instead of a crash loop (checked by hand with an unusable DATA_DIR) |
| A10-4 Transactions, WAL | Done | `tx()` around multi-step writes, `journal_mode=WAL`, clean close on SIGTERM (checked: the WAL is merged on shutdown) |

## 11b. LLM

| Rule | Status | Where |
|---|---|---|
| L-01 Output untrusted | Done | zod-validated. **Every quote is checked against the CV.** The score is recomputed by the app. Output is rendered as text. Tests: "sets a rating to 0 when the AI's evidence is not in the CV", "does not trust the AI for the score…", "rejects malformed AI output…" |
| L-02 Prompt injection; least-privilege tools | Done | Delimited, neutralised CV. No callable tools. Pattern detection plus the model's own flag cap confidence at 30, and sign-off requires an extra confirmation. Tests: "detects text aimed at the AI…", "asks for an explicit check when the CV may contain an injection" |
| L-03 No secrets in prompts; key from the UI, encrypted | Done | The key goes only in the `x-api-key` header. E-mail and phone numbers are masked before sending. |
| L-04 Cost and rate limits; local models | Partly | Rate limits and a `max_tokens` cap are in place. Local models are not supported: Anthropic's API was chosen for quote accuracy. This is a deliberate trade-off, disclosed in Settings. |

## SECURITY-BASELINE.md items beyond CLAUDE.md

| Item | Status |
|---|---|
| `umask 077` | Done (`server/src/index.ts`). Files checked: 0600, directories 0700 |
| Middleware order `requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler` | Done (`server/src/app.ts`; `loadSession` only reads the cookie, before `requireSession`) |
| CSV formula escaping | Done. Test: "a CSV export cell starting with = comes out escaped" |
| ReDoS: user patterns escaped | N/A: users can't enter regexes. The app's own patterns are bounded (`{0,40}`-style). |
| `Object.hasOwn` for user keys | N/A: user-supplied keys are never used for lookups (zod strict objects, `Map` for AI ids) |
| No inline `<script>` | Done (`web/index.html` loads one module file) |

## §12 Definition of Done: what ran

| Check | Result |
|---|---|
| Threat note | ✅ |
| Unit and integration tests, including negative security tests | ✅ 52/52 |
| Type check (`npm run typecheck` = lint) | ✅ No suppressions. There's no separate ESLint setup yet. |
| semgrep | ✅ Ran semgrep 1.187.0 with the `javascript`, `typescript`, `generic/secrets`, `dockerfile`, `github-actions` and `docker-compose` rule sets from semgrep-rules (the registry was unreachable). After fixes, the remaining hits are reviewed false positives: `jsx-not-internationalized` (i18n, not security); `javascript-confirm` (deliberate confirmation before deletes, A06-4); `html-in-template-string` in the degraded page (constant, now HTML-escaped); `missing-image-version` (the tag is in the `ARG`). Fixed: GCM `authTagLength` set explicitly. CI runs `p/owasp-top-ten`, `p/nodejsscan` and `p/secrets` with `--error`. |
| gitleaks | ✅ 8.30.1 (release checksum verified): no leaks |
| npm audit | ✅ 0 vulnerabilities |
| trivy | ⏳ O-5 (runs in CI) |
| `docker compose up` outside Umbrel | ⏳ O-5. The Node build was run outside Umbrel instead. |
| Umbrel lint | ⏳ O-3 |
| Umbrel test amd64 + arm64; Umbrel login off | ⏳ O-4 |
| Headers with `curl -I` | ✅ against the Node build. ZAP is ⏳ O-6. |
| CHANGELOG, image tag and digest | ✅ CHANGELOG. ⏳ digest is O-2. |
