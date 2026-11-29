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
3. Pick the genres you like: Home then suggests a movie and a series on each of your subscriptions, every day.
4. Optional, in Settings: a free MDBList key (Rotten Tomatoes critics and audience scores and IMDb, series too), a free OMDb key (Rotten Tomatoes, mostly movies, and IMDb) and a free Streaming Availability key from RapidAPI (English audio and subtitles per service).

## Preview (no install)

```
npm ci && npm run build:test-page    # → dist/streamscout-test.html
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

The UI uses the shared UI kit of the umbrel-apps store, with MyFinances as the source: the same
app frame (icon rail, "Your setup" sidebar, breadcrumb bar, phone top bar), cards, dropdowns,
sign-in screens and What's new as MyFinances and CV Matcher. It is React + shadcn/ui + Tailwind,
built into `web/dist` (`npm run build`). Don't edit `web/src/components/ui`, `web/src/components/kit`,
`web/src/styles/theme.css` or `web/src/lib/{theme,toast,utils}` here: change them in `../app/web`
and run `node ../scripts/sync-ui-kit.mjs`.

## Develop

```
npm ci
npm run check               # lint, type check, build the UI, tests (fake TMDB, no network), audit
DATA_DIR=$PWD/data npm start
npm run dev:web             # Vite on :5173 with hot reload, proxies /api to :3000
```

Node 22.13+ (uses the built-in `node:sqlite`). One runtime dependency: `hash-wasm` (Argon2id).

## Release

This folder lives in the `Discreto/umbrel-apps` store; the Umbrel package is `../umbrel-apps-streamscout/`.

1. Bump `version` in `../umbrel-apps-streamscout/umbrel-app.yml` (and its `releaseNotes`), the image
   tag in `../umbrel-apps-streamscout/docker-compose.yml`, `package.json`, `CHANGELOG.md` and
   `web/src/lib/changelog.ts`.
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
web/               the UI (React + the shared UI kit), built into web/dist; no inline scripts
  src/views/       Home (recommendations), Search, Settings
  src/components/  kit/ and ui/ (shared, copied from ../app/web), stream.tsx, setup-sidebar.tsx
  src/lib/         api, auth, data, router, countries, changelog (What's new: one entry per version)
  public/          theme-init.js (light/dark before paint), icon, web manifest
tests/             security + functional tests (node:test)
docs/security/     threat model, compliance map
.claude/skills/    Umbrel's official agent skills (vendored)
```
