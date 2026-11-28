# My Finances: a personal finance app for Umbrel

This repository is two things:

- **The app** (`app/`): TypeScript throughout. A Node server (Hono) with a SQLite database (Drizzle ORM) that also serves the web app (React 19 + Vite, styled with [shadcn/ui](https://ui.shadcn.com) and Tailwind CSS v4 in the look of Sure, with Lucide icons and Geist), all in one container.
- **Your own Umbrel Community App Store** (`umbrel-app-store.yml` + `alexandre-finances/`), so the app installs from the Umbrel App Store like any other app.

Your financial data stays on your Umbrel, in `~/umbrel/app-data/alexandre-finances/data/finances.db`. The Docker image published on GitHub contains only code.

## Look and feel

Modelled on [Sure](https://github.com/we-promise/sure), the open-source personal finance app (community fork of Maybe Finance): its colour tokens, card style and layout, built with shadcn/ui, Tailwind CSS, Radix UI and Lucide icons. The app keeps its own name and icon.

- a narrow icon rail on the left, and an accounts sidebar with your net worth, cash, savings, investments, home and mortgage (hide it with the panel button)
- a top bar with breadcrumbs and an eye button that blurs every amount (privacy mode)
- calm greys, white cards with a soft shadow edge, black primary buttons (white in dark mode), the Geist font and tabular figures
- light and dark mode that follow your device (or pick one under the sun/moon button)
- on phones a tab bar at the bottom and your accounts behind the panel button
- on first launch a three-step setup wizard, with a **Show me an example** button that fills the app with made-up data (removed again with one click). Nothing to configure over SSH and no `.env` file.

## What it does

- **Import bank files:** CAMT.053 XML (ING, Rabobank, ABN AMRO and most European banks), ING / Rabobank / ABN AMRO / Revolut CSV and TXT, and any other CSV through column mapping. Importing the same file twice adds nothing.
- **Categories and rules:** "description contains 'Albert Heijn' → Groceries", applied on every import and re-runnable with one button. There are built-in rules for Dutch and Portuguese merchants, plus sub-categories (e.g. Utilities → Energy, Water, …).
- **Overview:**
  - net worth, monthly cash flow, savings rate and expenses
  - a category chart next to a searchable list of transactions
  - spending per country
  - year-by-year comparison
- **Holidays:** spending per trip, with trips suggested from card payments abroad.
- **Subscriptions:** recurring payments found automatically, price increases, and a "who pays which year" rotation for shared subscriptions.
- **Taxes:** Dutch Tax Helper built in (see below): your Dutch income tax for 2021–2026, compared with your assessment, with guides to correct earlier years.
- **Mortgage:**
  - annuity, linear and interest-only loan parts
  - extra repayments, rate changes and tax relief
  - month-by-month table, checked against what your bank actually took
- **Transfers between your own accounts** (ING → Revolut) are matched, so they don't count as income or spending.
- **Export everything:** a JSON dump of all data, and CSV per table.
- **Installable** on your phone's home screen (PWA).

**Money is always an integer number of cents**: in the database, the API, the import code and every calculation. Interest rates and tax relief are integer basis points (1.59% = 159). Mortgage interest is worked out per month and rounded to the cent, as banks charge it.

## Install on your Umbrel

### 1. Put this repository on GitHub
Create a **public** repository named `umbrel-apps` and upload all the files from this folder, including the hidden `.github` folder. This copy lives at `Discreto/umbrel-apps`, and the GitHub username is already filled in:
- `alexandre-finances/docker-compose.yml` (the `image:` line)
- `alexandre-finances/umbrel-app.yml` (the icon and links)

### 2. Build the multi-arch image
Umbrel Home and other x86 machines need `linux/amd64`; a Raspberry Pi needs `linux/arm64`. The image has to contain both.

**Option A: GitHub Actions (recommended).** Pushing to `main` runs `.github/workflows/build.yml`. It type-checks, runs the tests, `npm audit`, semgrep and gitleaks; then builds the image, scans it with Trivy, builds both architectures with `docker buildx` and pushes `ghcr.io/<you>/my-finances:<version>` with an SBOM and provenance, and signs it with cosign. Follow it in the repository's **Actions** tab; it takes about 5–10 minutes. The run's summary shows the image as `tag@sha256:…`: put that line in `alexandre-finances/docker-compose.yml` (CLAUDE.md U-03), or run `scripts/pin-images.sh <version>`.

**Option B: on your own computer** (needs Docker Desktop or Docker Engine with buildx):
```bash
# one-time: log in to GitHub Container Registry with a personal access token that has write:packages
echo "$GITHUB_TOKEN" | docker login ghcr.io -u Discreto --password-stdin
# one-time: a builder that can build for other CPU types (uses QEMU emulation)
docker buildx create --name multiarch --use
docker run --privileged --rm tonistiigi/binfmt --install arm64,amd64

cd app
docker buildx build --platform linux/amd64,linux/arm64 \
  -t ghcr.io/discreto/my-finances:0.7.0 \
  --push .
cd .. && scripts/pin-images.sh 0.6.0   # writes tag@sha256 into the compose file
```
To run it locally first, outside Umbrel: `cd app && docker compose up --build` and open http://localhost:8000 (data in `app/data`). The base image is pinned by digest with `scripts/pin-images.sh` (run it once; Dependabot keeps it up to date).

The Dockerfile has three stages:
- **Build:** the web app and the server bundle are built once, on your machine's own architecture. The result is plain JavaScript.
- **Native module:** only the native SQLite driver (`better-sqlite3`) is installed for each target architecture.
- **Runtime:** a slim Node 22 image that runs as user 1000 and keeps all data in `/data`.

### 3. Make the image public
On GitHub: your profile → **Packages** → `my-finances` → **Package settings** → **Change visibility** → Public. Umbrel can't sign in to GitHub, so it can only download public images. The image contains code only, never your data.

### 4. Add the store to Umbrel and install
On your Umbrel: **App Store** → `⋯` (top right) → **Community App Stores** → paste `https://github.com/Discreto/umbrel-apps` → **Add**. Open the **Alexandre** store and install **My Finances**. It opens behind your normal Umbrel login; the first time, you create the app's own password and save your recovery codes.

How it fits umbrelOS 1.x:
- The app folder is named after the app ID (`alexandre-finances`).
- `app_proxy` points `APP_HOST: alexandre-finances_web_1` at `APP_PORT: 8000`. `PROXY_AUTH_ADD` isn't set, so Umbrel's login stays on.
- The only persistent data is the `${APP_DATA_DIR}/data:/data` bind mount (database, cached shop logos, and `secret.key` when no `SECRET_KEY` is given). `storage: dataRoot: data` lets umbrelOS 2.0 move it to another drive; the logo cache is left out of backups.
- `exports.sh` derives a per-install `SECRET_KEY` with `derive_entropy`; it encrypts secrets at rest (the tax module's API key).
- The container runs as user 1000 with a read-only root filesystem, no capabilities, `no-new-privileges` and memory/CPU limits.

### 5. Install it on your phone
Open the app on your phone through your Umbrel's address, then use **Add to Home Screen** (Safari) or **Install app** (Chrome).

### Store assets

- **Icon:** `alexandre-finances/icon.svg`, a full square with no rounded corners (umbrelOS rounds it).
- **Screenshots:** `alexandre-finances/gallery/1.jpg`, `2.jpg`, `3.jpg`, 1920×1080 (16:9), taken from the preview after pressing Show me an example (made-up data). Retake them whenever the look changes.
- In a community store, `icon` and `gallery` in `umbrel-app.yml` are full URLs to these files on GitHub (raw.githubusercontent.com). Plain file names only work in Umbrel's official store, which hosts images in its separate `umbrel-apps-gallery` repository. If you ever submit there, you'd add the same files to that repository and switch to the file names.

### Updating
Bump `version` in `alexandre-finances/umbrel-app.yml` and the image tag in `alexandre-finances/docker-compose.yml` to the same number (e.g. `0.6.1`), and after the build paste the new digest, add a short entry at the top of `app/web/src/lib/changelog.ts` (it feeds the What's new button), then push. GitHub builds the new image and Umbrel offers the update. Database migrations run automatically when the app starts, and your data is kept.

## Security

Development follows [CLAUDE.md](CLAUDE.md) (OWASP Top 10:2025, ASVS 5.0 level 2, Umbrel packaging rules). Umbrel's official agent skills are vendored in `.claude/skills/`.
- **Threat notes:** [docs/security/threat-model.md](docs/security/threat-model.md). **Rule-by-rule status and open items:** [docs/security/compliance.md](docs/security/compliance.md).
- **Login:** the app has its own password (Argon2id) and recovery codes, so it stays protected when "Require Umbrel login" is off, over Tor, or from other devices. Sessions are HttpOnly, SameSite=Strict cookies; idle 12 h, absolute 30 days.
- **Forgot the password:** use a recovery code on the sign-in page. Lost those too? Stop the app, delete the `auth_user` row from `finances.db` and start it again to create a new password; your data stays (this needs SSH, so keep the codes safe).
- **Tests:** `tests/security.test.ts` holds the negative tests (401/403/413/400/429, lockout, CSRF, SSRF, uploads).

## Develop

```bash
cd app
npm install
npm run dev:server        # API on http://localhost:8000 (data in server/data-dev)
npm run dev:web           # web app on http://localhost:5173, proxies /api to the server
npm test                  # unit + API tests (vitest)
npm run typecheck
npm run build             # web/dist + server/dist/server.mjs
npm run build:preview     # preview/my-finances-preview.html (single file, runs in the browser)
```

### Project layout
```
app/
  shared/src/       types (Account, Transaction, Category, Rule, …) and all finance logic:
                    money (cents), importers (CSV, CAMT.053), rules, transfers, mortgage,
                    subscriptions, summaries. Used by both server and web.
  server/src/       Hono API (app.ts), Drizzle schema (db/schema.ts), migration runner,
                    logo fetching, Node entry (index.ts)
  server/drizzle/   SQL migrations generated from the schema
  web/src/          React app: views/ (one file per screen), components/ui/ (shadcn/ui components, new-york style), components/finance.tsx (app pieces), lib/
  web/public/       PWA manifest, service worker, icons
  tests/            vitest tests + sample bank files
  Dockerfile
```

### Changing the database
Edit `server/src/db/schema.ts`, then run `npm run db:generate -w server` (drizzle-kit writes a new SQL file to `server/drizzle/`). The app applies new migrations at start-up and records them in `__migrations`.

### The preview
`npm run build:preview` builds a single HTML page that runs the same Hono server and Drizzle migrations inside the browser on SQLite compiled to WebAssembly (sql.js). It starts empty; Show me an example loads the made-up example data. It's handy for trying out design changes without an Umbrel.

### Taxes (Dutch Tax Helper module)
The Taxes section is the `@alexandre/dutch-tax-module` package, installed from `app/vendor/alexandre-dutch-tax-module-<version>.tgz` (built from `dutch-tax/module`, see its README).
- **Server:** `server/src/tax.ts` mounts its API at `/api/tax` and keeps its data in this database, in the tables `tax_kv` and `tax_blobs` (migration `0001_dutch_tax_module`).
- **Web:** `App.tsx` adds the Taxes item, which renders `<TaxModule apiBase="/api/tax" />`. `globals.css` has the `@source` line that lets Tailwind see the module's classes.
- **Updating the module:** run `cd dutch-tax/module && npm run pack` (after bumping its version), copy the new `.tgz` into `app/vendor/`, update the file name in `server/package.json` and `web/package.json`, then run `npm install`.

## Notes and limits
- Amounts are treated as euros. Foreign-currency card payments are fine, because your bank already converts them; the original currency is kept for reference.
- Excel files (`.xls`/`.xlsx`) aren't imported: use your bank's CAMT.053 or CSV export.
- Mortgage payments are gross (before *hypotheekrenteaftrek*); set the tax relief % on the loan part to see net amounts.


# Dutch Tax Helper: the second app in this store

`alexandre-dutch-tax/` (store package) and `dutch-tax/` (source) hold a second app with the same look, structure and tooling as My Finances: an icon rail, a tax years sidebar, the privacy button, a first-launch setup, What's new, Geist, the same UI kit, and the same Hono server that also runs inside the browser for the preview.

It estimates the whole Dutch income tax return (box 1, 2 and 3) for 2021–2026 and compares it with your assessment: paid too much, accurate (within €10) or paid too little. Every rate is taken from belastingdienst.nl and linked in the app.

## Install
Same steps as My Finances above, with these names:
- The GitHub username (`Discreto`) is already filled in in `alexandre-dutch-tax/docker-compose.yml` and `alexandre-dutch-tax/umbrel-app.yml`.
- Pushing to `main` runs `.github/workflows/build-dutch-tax.yml`, which builds `ghcr.io/<you>/dutch-tax-helper:<version>`. Make that package public as in step 3.
- In the Alexandre store, install **Dutch Tax Helper**. It uses port 8631 and opens behind your Umbrel login.

Option B, on your own computer:
```bash
cd dutch-tax
docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/discreto/dutch-tax-helper:3.0.0 --push .
```

## How it differs from My Finances
- **Data as JSON files, not SQLite.** `/data/state.json` (figures), `/data/settings.json` (API key and model) and `/data/uploads/` (documents plus `index.json`). Writes are atomic. Older data is upgraded automatically on start (`server/src/store.ts`, `migrateState`).
- **Whole euros, not cents.** Tax amounts are rounded down to whole euros, as the Belastingdienst does.
- **No native dependencies.** The image is just `server.mjs` plus the built web app.
- **Optional outbound call.** Only if you add an Anthropic API key in Settings are uploaded documents sent to the Anthropic API to read the figures. The key never leaves the server and is not in the export.

## Develop
```bash
cd dutch-tax
npm install
npm run dev:server   # API on :8000, data in ./data-dev
npm run dev:web      # Vite on :5173, proxies /api
npm run typecheck && npm test
npm run build:preview   # single-file preview in ../preview/
```

Layout: `shared/src` (tax engine: `tax.ts` box 3, `income.ts` box 1 and 2, with sources), `server/src` (`app.ts` the Hono API, `store.ts` the storage interface, `index.ts` the Umbrel entry point), `web/src` (React app; `views/`, `components/`, `lib/`, `preview/main.tsx`), `tests/`.

## Updating
Bump `version` in `alexandre-dutch-tax/umbrel-app.yml`, the image tag in `alexandre-dutch-tax/docker-compose.yml` and `dutch-tax/package.json`, add an entry at the top of `dutch-tax/web/src/lib/changelog.ts`, and push. When the Belastingdienst publishes final 2026 box 3 rates, update `RATES[2026]` in `shared/src/tax.ts` and drop `prov`.

If you used the earlier standalone `nltax` store for this app: remove that store from Umbrel and install from the Alexandre store instead. Export your figures first under Settings → Export, then enter them again (the data folders are separate per app ID).


# StreamScout: the third app in this store

`umbrel-apps-streamscout/` (store package) and `streamscout/` (source) hold StreamScout: search a
series or movie and see, season by season, whether it streams in your home country, and if not,
every country that has it, on which service, and whether your VPN (31 providers built in, or your
own list) has servers there. Data: TMDB's watch-provider API (by JustWatch). Same look as My
Finances: icon rail, Light/Dark/System, What's new.

## Install
Same steps as My Finances above, with these names:
- Pushing to `main` runs `.github/workflows/build-streamscout.yml`, which tests, scans and builds
  `ghcr.io/discreto/streamscout:<version>` (version from `umbrel-apps-streamscout/umbrel-app.yml`).
  Copy the `tag@digest` from the run summary into `umbrel-apps-streamscout/docker-compose.yml`,
  and make the `streamscout` package public as in step 3.
- In the umbrel-apps store, install **StreamScout**. It uses port 3417, opens behind your Umbrel
  login, then asks you to create its own account and paste a free TMDB API key.

## How it differs from My Finances
- **Plain JavaScript, no build step.** Node 22.13+ with the built-in `node:sqlite`; one runtime
  dependency (`hash-wasm`, Argon2id). The UI is the design baseline ported to plain CSS/JS.
- **One outbound host.** It only talks to `api.themoviedb.org` and `image.tmdb.org`, through an
  SSRF-safe fetch. The TMDB key is stored encrypted (AES-256-GCM).

## Develop and preview
```bash
cd streamscout
npm ci && npm run lint && npm test
DATA_DIR=$PWD/data npm start          # http://localhost:3000
node scripts/build-test-page.js      # dist/streamscout-test.html: open it, click "Try demo data"
```
Every CI run attaches that preview file as the artifact `streamscout-preview`. Details:
`streamscout/README.md`, release notes in `streamscout/CHANGELOG.md`.
