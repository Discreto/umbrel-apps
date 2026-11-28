# StreamScout

Search a series or movie. For each season StreamScout checks your home country first; if it
doesn't stream there, it lists every country that has it, with the service, the country flag
and whether your VPN has servers there (31 providers built in, or your own list). Data: TMDB's watch-provider API (by JustWatch).

Security rules: `CLAUDE.md` and `SECURITY-BASELINE.md`. Status: `docs/security/compliance.md`
(open items at the top). Threat model: `docs/security/threat-model.md`.

## First run

1. Open the app and create your account. Save the 10 recovery codes it shows once.
2. Paste your TMDB API Read Access Token (or API key) from themoviedb.org → Settings → API.
   It's stored encrypted (AES-256-GCM) and never shown again.
3. Search.

## Preview (no install)

```
node scripts/build-test-page.js      # → dist/streamscout-test.html
```

Open `dist/streamscout-test.html` in Chrome, Safari or Firefox. Click **Try demo data** to
click through made-up titles with no key, or paste your TMDB key and search real data.
CI builds this file for every change (run artifact `streamscout-preview`) and attaches it to
the GitHub Release when you push a `streamscout-vX.Y.Z` tag. The key stays in the page's memory only. There's no
account on the test page; the app adds login and encrypted storage.

## Run with plain Docker

```
cp .env.example .env        # optional
docker compose up -d        # http://localhost:3000
```

Data lives in `./data` (database, encrypted settings, image cache, and `secret.key` if no
`SECRET_KEY` is set). Back up `./data`; `data/cache` can be skipped.

## Look and feel

The UI follows the My Finances design baseline (rail + breadcrumb bar on a computer, top bar +
tab bar on a phone, cards, Light/Dark/System, What's new). It is ported to plain CSS and
JavaScript instead of React/Tailwind, so the app keeps zero front-end dependencies and no build
step. Tokens live at the top of `web/style.css`; edit them there only.

## Develop

```
npm ci
npm run lint
npm test                    # 43 tests, uses a fake TMDB; no network needed
DATA_DIR=$PWD/data npm start
```

Node 22.13+ (uses the built-in `node:sqlite`). One runtime dependency: `hash-wasm` (Argon2id).

## Release

This folder lives in the `Discreto/umbrel-apps` store; the Umbrel package is `../umbrel-apps-streamscout/`.

1. Bump `version` in `../umbrel-apps-streamscout/umbrel-app.yml` (and its `releaseNotes`), the image
   tag in `../umbrel-apps-streamscout/docker-compose.yml`, `package.json`, `CHANGELOG.md` and
   `web/changelog.js`.
2. Push to `main`. `.github/workflows/build-streamscout.yml` tests, scans, builds amd64 + arm64,
   signs and publishes `ghcr.io/discreto/streamscout:<version>`; the run summary shows `tag@digest`.
3. Put that line in `../umbrel-apps-streamscout/docker-compose.yml` (or run
   `scripts/pin-images.sh app ghcr.io/discreto/streamscout:<version> ../umbrel-apps-streamscout/docker-compose.yml`), push.
4. First time only: make the GHCR package `streamscout` public.
5. Optional: tag `streamscout-v<version>` to get a GitHub Release with the preview file attached.

The Node base image is pinned in `Dockerfile`; refresh it with `scripts/pin-images.sh base`.

## Layout

```
server/            app code (Node, no framework)
  vpns.js          VPN providers and their server countries (hand-maintained data)
  security/        auth, passwords, sessions, CSRF/headers, rate limits, SSRF-safe fetch, crypto, logging
web/               static UI (no inline scripts; DOM built with textContent)
  style.css        the My Finances design tokens and components, as plain CSS (light + dark)
  icons.js         the Lucide icons the UI uses (ISC), built with createElementNS
  changelog.js     release notes for the What's new screen: add an entry per version
  fonts/           Geist (SIL OFL 1.1), bundled so it works offline
tests/             security + functional tests (node:test)
docs/security/     threat model, compliance map
.claude/skills/    Umbrel's official agent skills (vendored)
```
