# umbrel-apps: MyFinances, StreamScout, CV Matcher and MyParcels for Umbrel

This repository is your own **Umbrel Community App Store** (`umbrel-app-store.yml`) with four apps that look and work the same:

| App | Source | Store package | Port |
| --- | --- | --- | --- |
| **MyFinances**: bank uploads, spending, mortgage and Dutch taxes | `app/` (+ `dutch-tax/` for the Taxes section) | `umbrel-apps-myfinances/` | 8742 |
| **StreamScout**: where a series streams, season by season | `streamscout/` | `umbrel-apps-streamscout/` | 3417 |
| **CV Matcher**: check your own CV against jobs, with quotes as evidence, plus a job feed | `cvmatcher/` | `umbrel-apps-cvmatcher/` | 3877 |
| **MyParcels**: follow your packages (PostNL, DHL and more via 17TRACK) | `myparcels/` | `umbrel-apps-myparcels/` | 3961 |
| **MyCollections**: pins, lanyards and other collections with photos, AI descriptions and a wishlist | `mycollections/` | `umbrel-apps-mycollections/` | 3965 |
| **MyGallery** (was MyPictures): your photos and videos by month and tag, shared with people on the app or through links | `mypictures/` | `umbrel-apps-mypictures/` | 3967 |
| **MyFlights**: your flights with delay, cancellation and gate-change notifications (ntfy) | `myflights/` | `umbrel-apps-myflights/` | 3969 |
| **MyVouchers**: gift cards and vouchers with codes, PINs, expiry reminders and offers to use them on (ntfy) | `myvouchers/` | `umbrel-apps-myvouchers/` | 3975 |
| **MySongs**: song lyrics, setlists and a stage teleprompter that follows the song, also without internet | `mysongs/` | `umbrel-apps-mysongs/` | 3977 |
| **MyLingo**: learn Dutch and other languages in conversations and roleplays with an AI that corrects you | `mylingo/` | `umbrel-apps-mylingo/` | 3979 |
| **MyKeys**: one place for the API keys the apps use | `mykeys/` | `umbrel-apps-mykeys/` | 3981 |
| **Pocket ID** (upstream app, packaged only): one passkey sign-in (OpenID Connect) for your apps | upstream image `pocketid/pocket-id` | `umbrel-apps-pocket-id/` | 3971 |
| **AI Queue**: one line for Ollama, shared by your apps, so each one shows who is ahead (no account: nothing private on its page) | `ai-queue/` | `umbrel-apps-ai-queue/` | 3973 |

## Every app: a Public address setting

Each app has **Settings → Public address**: the https address it's published at (a Cloudflare tunnel,
e.g. `https://myparcels.pinheiroferreira.com`). With the option on, opening the app from Umbrel's local
link redirects to that address. Page opens only; never API calls or `/health`; never requests that came
through Cloudflare (no loops); `?local` in the address stays local. New apps must include it
(`security/public-address` on the server, `components/public-address.tsx` in the web app, with tests).
For the tunnel itself, switch off "Require Umbrel login" for the app in Umbrel (the app has its own
account): Umbrel's login lives on port 2000, which the tunnel doesn't publish.

## Every new app: published through the tunnel

The Cloudflare tunnel "UmbrelOS Amsterdam" publishes the apps on `pinheiroferreira.com`. When a new app is
first installed, publish it with (after its first account exists, because until then the page lets anyone create it)

```sh
NODE_USE_ENV_PROXY=1 node scripts/tunnel-route.mjs <name> <umbrel port> --dry-run   # look first
NODE_USE_ENV_PROXY=1 node scripts/tunnel-route.mjs <name> <umbrel port>
```

It adds `https://<name>.pinheiroferreira.com -> http://<Umbrel IP>:<port>` to the tunnel (before the catch-all)
and the proxied CNAME, keeps every other route and record, and refuses to overwrite a different existing one.
The Cloudflare API token (Cloudflare Tunnel: Edit, Account Settings: Read, Zone: Read, DNS: Edit for the zone)
is a network secret of the Claude Code environment: never in the repo or an environment variable. Then set the
app's Settings → Public address, and switch off "Require Umbrel login" for it in Umbrel.

## One look for every app: the shared UI kit

The look is that of MyTrips. MyFinances holds the source: its app frame and building blocks are the **shared UI kit**, and the other apps use exact copies:

- `src/components/kit/`: the app frame (top bar with the menu, a side panel that folds away, the account menu with language and light or dark, and on a phone a floating top bar and tab bar with a + button), covers (the large picture a start screen opens with, and its strip of figures), page blocks (page header, section cards, stat cards, fields, notices, empty states, two-click delete), the sign-in pieces (centred card, recovery codes, "Confirm it's you"), What's new (pop-up and full screen) and a searchable dropdown for long lists.
- `src/components/ui/`: the shadcn/ui components (buttons, inputs, native selects for short lists, dialogs, tables, …).
- `src/styles/theme.css`: the colour tokens for light and dark, Geist, corner sizes, pill buttons, small capital labels, card shadows and the segmented control. `src/lib/theme.tsx`, `toast.tsx`, `utils.ts` and the Geist font.

Each app keeps only its own `src/app.config.ts` (name, icon, storage prefix), `src/lib/changelog.ts`, icon, routes and screens.
Change the kit in `app/web/src/…`, then run `node scripts/sync-ui-kit.mjs` to copy it into `streamscout/web`, `cvmatcher/web`, `myparcels/web`, `mycollections/web`, `mypictures/web`, `myflights/web`, `myvouchers/web`, `mysongs/web`, `mylingo/web` and `mykeys/web`. CI runs `node scripts/sync-ui-kit.mjs --check` and fails when a copy differs.

# MyFinances

- **The app** (`app/`): TypeScript throughout. A Node server (Hono) with a SQLite database (Drizzle ORM) that also serves the web app (React 19 + Vite, styled with [shadcn/ui](https://ui.shadcn.com) and Tailwind CSS v4, with Lucide icons and Geist), all in one container.
- **Your own Umbrel Community App Store** (`umbrel-app-store.yml` + `umbrel-apps-myfinances/`), so the app installs from the Umbrel App Store like any other app.

Your financial data stays on your Umbrel, in `~/umbrel/app-data/umbrel-apps-myfinances/data/finances.db`. The Docker image published on GitHub contains only code.

## Look and feel

Built with shadcn/ui, Tailwind CSS, Radix UI and Lucide icons.

- the menu in a bar at the top, and an accounts panel on the left with your net worth, cash, savings, investments, home and mortgage (the « button folds it away)
- Month opens with what you spent as a large cover
- an eye button in the top bar that blurs every amount (privacy mode)
- calm greys, round white cards with a soft shadow edge, black primary buttons (white in dark mode), the Geist font and tabular figures
- light and dark mode that follow your device (or pick one under your initial)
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
- **Subscriptions:**
  - recurring payments found automatically, plus the ones you add yourself, with a "who pays which year" rotation for shared ones
  - a list with search, filters and sorting; a calendar per month; statistics per month, category, payment method and payer
  - a monthly budget, and tips about price rises, overlapping services and cancelled subscriptions that are still charged
  - prices in other currencies, counted in euros at the European Central Bank's daily rate
  - reminders before a payment or to cancel in time, in the app and on your phone (ntfy), and a private calendar address (iCalendar)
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
- `umbrel-apps-myfinances/docker-compose.yml` (the `image:` line)
- `umbrel-apps-myfinances/umbrel-app.yml` (the icon and links)

### 2. Build the multi-arch image
Umbrel Home and other x86 machines need `linux/amd64`; a Raspberry Pi needs `linux/arm64`. The image has to contain both.

**Option A: GitHub Actions (recommended).** Pushing to `main` runs `.github/workflows/build.yml`. It type-checks, runs the tests, `npm audit`, semgrep and gitleaks; then builds the image, scans it with Trivy, builds both architectures with `docker buildx` and pushes `ghcr.io/<you>/myfinances:<version>` with an SBOM and provenance, and signs it with cosign. Follow it in the repository's **Actions** tab; it takes about 5–10 minutes. The run's summary shows the image as `tag@sha256:…`: put that line in `umbrel-apps-myfinances/docker-compose.yml` (CLAUDE.md U-03), or run `scripts/pin-images.sh <version>`.

**Option B: on your own computer** (needs Docker Desktop or Docker Engine with buildx):
```bash
# one-time: log in to GitHub Container Registry with a personal access token that has write:packages
echo "$GITHUB_TOKEN" | docker login ghcr.io -u Discreto --password-stdin
# one-time: a builder that can build for other CPU types (uses QEMU emulation)
docker buildx create --name multiarch --use
docker run --privileged --rm tonistiigi/binfmt --install arm64,amd64

cd app
docker buildx build --platform linux/amd64,linux/arm64 \
  -t ghcr.io/discreto/myfinances:0.7.0 \
  --push .
cd .. && scripts/pin-images.sh 0.6.0   # writes tag@sha256 into the compose file
```
To run it locally first, outside Umbrel: `cd app && docker compose up --build` and open http://localhost:8000 (data in `app/data`). The base image is pinned by digest with `scripts/pin-images.sh` (run it once; Dependabot keeps it up to date).

The Dockerfile has three stages:
- **Build:** the web app and the server bundle are built once, on your machine's own architecture. The result is plain JavaScript.
- **Native module:** only the native SQLite driver (`better-sqlite3`) is installed for each target architecture.
- **Runtime:** a slim Node 22 image that runs as user 1000 and keeps all data in `/data`.

### 3. Make the image public
On GitHub: your profile → **Packages** → `myfinances` → **Package settings** → **Change visibility** → Public. Umbrel can't sign in to GitHub, so it can only download public images. The image contains code only, never your data.

### 4. Add the store to Umbrel and install
On your Umbrel: **App Store** → `⋯` (top right) → **Community App Stores** → paste `https://github.com/Discreto/umbrel-apps` → **Add**. Open the **umbrel-apps** store and install **MyFinances**. It opens behind your normal Umbrel login; the first time, you create the app's own password and save your recovery codes.

How it fits umbrelOS 1.x:
- The app folder is named after the app ID (`umbrel-apps-myfinances`).
- `app_proxy` points `APP_HOST: umbrel-apps-myfinances_web_1` at `APP_PORT: 8000`. `PROXY_AUTH_ADD` isn't set, so Umbrel's login stays on.
- The only persistent data is the `${APP_DATA_DIR}/data:/data` bind mount (database, cached shop logos, and `secret.key` when no `SECRET_KEY` is given). `storage: dataRoot: data` lets umbrelOS 2.0 move it to another drive; the logo cache is left out of backups.
- `exports.sh` derives a per-install `SECRET_KEY` with `derive_entropy`; it encrypts secrets at rest (the tax module's API key).
- The container runs as user 1000 with a read-only root filesystem, no capabilities, `no-new-privileges` and memory/CPU limits.

### 5. Install it on your phone
Open the app on your phone through your Umbrel's address, then use **Add to Home Screen** (Safari) or **Install app** (Chrome).

### Store assets

- **Icon:** `umbrel-apps-myfinances/icon.svg`, a full square with no rounded corners (umbrelOS rounds it).
- **Screenshots:** `umbrel-apps-myfinances/gallery/1.jpg`, `2.jpg`, `3.jpg`, 1920×1080 (16:9), taken from the preview after pressing Show me an example (made-up data). Retake them whenever the look changes.
- In a community store, `icon` and `gallery` in `umbrel-app.yml` are full URLs to these files on GitHub (raw.githubusercontent.com). Plain file names only work in Umbrel's official store, which hosts images in its separate `umbrel-apps-gallery` repository. If you ever submit there, you'd add the same files to that repository and switch to the file names.

### Updating
Bump `version` in `umbrel-apps-myfinances/umbrel-app.yml` and the image tag in `umbrel-apps-myfinances/docker-compose.yml` to the same number (e.g. `0.6.1`), and after the build paste the new digest, add a short entry at the top of `app/web/src/lib/changelog.ts` (it feeds the What's new button), then push. GitHub builds the new image and Umbrel offers the update. Database migrations run automatically when the app starts, and your data is kept.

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
npm run build:preview     # preview/myfinances-preview.html (single file, runs in the browser)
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
The Taxes section is the `@myfinances/dutch-tax-module` package, installed from `app/vendor/myfinances-dutch-tax-module-<version>.tgz` (built from `dutch-tax/module`, see its README).
- **Server:** `server/src/tax.ts` mounts its API at `/api/tax` and keeps its data in this database, in the tables `tax_kv` and `tax_blobs` (migration `0001_dutch_tax_module`).
- **Web:** `App.tsx` adds the Taxes item, which renders `<TaxModule apiBase="/api/tax" />`. `globals.css` has the `@source` line that lets Tailwind see the module's classes.
- **Updating the module:** run `cd dutch-tax/module && npm run pack` (after bumping its version), copy the new `.tgz` into `app/vendor/`, update the file name in `server/package.json` and `web/package.json`, then run `npm install`.

## Notes and limits
- Amounts are treated as euros. Foreign-currency card payments are fine, because your bank already converts them; the original currency is kept for reference.
- Excel files (`.xls`/`.xlsx`) aren't imported: use your bank's CAMT.053 or CSV export.
- Mortgage payments are gross (before *hypotheekrenteaftrek*); set the tax relief % on the loan part to see net amounts.


# The Taxes source (`dutch-tax/`)

`dutch-tax/` is the source of the Taxes section in MyFinances. It isn't a separate app: it is packed into `@myfinances/dutch-tax-module` and installed into `app/` from `app/vendor/` (see "Taxes (Dutch Tax Helper module)" above).

It estimates the whole Dutch income tax return (box 1, 2 and 3) for 2021–2026 and compares it with your assessment: paid too much, accurate (within €10) or paid too little. Every rate is taken from belastingdienst.nl and linked in the app. Tax amounts are rounded down to whole euros, as the Belastingdienst does.

## Develop
```bash
cd dutch-tax
npm install
npm run dev:server   # API on :8000, data in ./data-dev
npm run dev:web      # Vite on :5173, proxies /api
npm run typecheck && npm test
cd module && npm run pack   # → dutch-tax/dist-module/myfinances-dutch-tax-module-<version>.tgz
```

Layout: `shared/src` (tax engine: `tax.ts` box 3, `income.ts` box 1 and 2, with sources), `server/src` (`app.ts` the Hono API, `module.ts` the router MyFinances mounts, `store.ts` the storage interface), `web/src` (React screens; `module/` is what the package exports), `module/` (package build), `tests/`.

## Updating
Bump `version` in `dutch-tax/module/package.json`, add an entry at the top of `dutch-tax/web/src/lib/changelog.ts`, pack the module and install it into `app/` as described above. When the Belastingdienst publishes final 2026 box 3 rates, update `RATES[2026]` in `shared/src/tax.ts` and drop `prov`.

If you used the earlier standalone Dutch Tax Helper app: export your figures there under Settings → Export, then in MyFinances open Taxes → Settings → Import figures. Uploaded documents aren't included, so add those again.


# StreamScout

`umbrel-apps-streamscout/` (store package) and `streamscout/` (source) hold StreamScout: search a
series or movie and see, season by season, whether it streams in your home country, and if not,
every country that has it, on which service, and whether your VPN (31 providers built in, or your
own list) has servers there. Data: TMDB's watch-provider API (by JustWatch). Built on the shared UI
kit, so it looks and works like MyFinances.

## Install
Same steps as MyFinances above, with these names:
- Pushing to `main` runs `.github/workflows/build-streamscout.yml`, which tests, scans and builds
  `ghcr.io/discreto/streamscout:<version>` (version from `umbrel-apps-streamscout/umbrel-app.yml`).
  Copy the `tag@digest` from the run summary into `umbrel-apps-streamscout/docker-compose.yml`,
  and make the `streamscout` package public as in step 3.
- In the umbrel-apps store, install **StreamScout**. It uses port 3417, opens behind your Umbrel
  login, then asks you to create its own account and paste a free TMDB API key.

## How it differs from MyFinances
- **Plain JavaScript server.** Node 22.13+ with the built-in `node:sqlite`; one runtime
  dependency (`hash-wasm`, Argon2id). The UI (React + the kit, in `web/`) is built into `web/dist`,
  which the server reads once at start.
- **One outbound host.** It only talks to `api.themoviedb.org` and `image.tmdb.org`, through an
  SSRF-safe fetch. The TMDB key is stored encrypted (AES-256-GCM).

## Develop and preview
```bash
cd streamscout
npm ci && npm run check             # lint, type check, build, tests, audit
DATA_DIR=$PWD/data npm start          # http://localhost:3000 (after npm run build)
npm run build:test-page              # dist/streamscout-test.html: open it, click "Try demo data"
```
Every CI run attaches that preview file as the artifact `streamscout-preview`. Details:
`streamscout/README.md`, release notes in `streamscout/CHANGELOG.md`.


# CV Matcher

`umbrel-apps-cvmatcher/` (store package) and `cvmatcher/` (source) hold CV Matcher: paste a job posting,
set weighted criteria (the AI can suggest them), upload CVs (PDF, Word or text), and get an AI draft per
CV: each criterion rated 0–4 with quotes copied from the CV, quotes checked against the CV text, a score
calculated by the app and a confidence level. A person signs off every decision. Built on the shared UI kit.

## Install
Same steps as MyFinances above, with these names:
- Pushing to `main` runs `.github/workflows/build-cvmatcher.yml`, which tests, scans and builds
  `ghcr.io/discreto/cvmatcher:<version>` (version from `umbrel-apps-cvmatcher/umbrel-app.yml`).
  Copy the `tag@digest` from the run summary into `umbrel-apps-cvmatcher/docker-compose.yml`
  (or run `cvmatcher/scripts/pin-images.sh`), and make the `cvmatcher` package public as in step 3.
- In the umbrel-apps store, install **CV Matcher**. It uses port 3877, opens behind your Umbrel login,
  then asks you to create its own account. Add an Anthropic API key in Settings to run assessments.

## How it differs from MyFinances
- **Express server, TypeScript, `node:sqlite`.** The secret key comes from `exports.sh` on Umbrel, or is
  generated into the data folder when run with plain Docker Compose (`cvmatcher/app/docker-compose.yml`).
- **One optional outbound call.** Only when you press Assess or Suggest criteria are the CV text and the
  criteria sent to Anthropic, with your own key. Contact details are masked first.

## Develop
```bash
cd cvmatcher
npm ci
npm run dev:server   # API on :8080, data in DATA_DIR
npm run dev:web      # Vite on :5173, proxies /api
npm run typecheck && npm test && npm run build
```
Details: `cvmatcher/README.md`, security notes in `cvmatcher/docs/security/`.


# MyParcels

`umbrel-apps-myparcels/` (store package) and `myparcels/` (source) hold MyParcels: add a tracking number,
and the app follows the package through 17TRACK (PostNL, DHL and thousands of other carriers), grouped by
what needs your attention. Confirm a delivered package as received and it moves to the archive. Built on the
shared UI kit, with the same Express + `node:sqlite` server base as CV Matcher. Details in `myparcels/README.md`.

## Install
- Pushing to `main` runs `.github/workflows/build-myparcels.yml`, which tests, scans and builds
  `ghcr.io/discreto/myparcels:<version>` (version from `myparcels/package.json`). Make the `myparcels`
  package public once (as in step 3), then pin the `tag@digest` in `umbrel-apps-myparcels/docker-compose.yml`.
- In the umbrel-apps store, install **MyParcels** (port 3961). Create its own account, then add your
  17TRACK API key in Settings.
