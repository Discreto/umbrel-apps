# Handover: working on these apps in a new Claude session

Start a new Claude Code session on **Discreto/umbrel-apps** and say:
“Read docs/HANDOVER.md and CLAUDE.md, then continue.”
CLAUDE.md holds the binding rules (security, Umbrel packaging, owner preferences). This file holds how the
work has been done so far, so a new session can carry on the same way.

## The apps (all installed on the owner's Umbrel, December 2026)

| Folder | Umbrel app id | Image (ghcr.io/discreto/…) | Version | Stack | Tests |
|---|---|---|---|---|---|
| `app/` | umbrel-apps-myfinances (MyFinances) | myfinances | 1.10.0 | Hono + Drizzle, npm workspaces (web, server, shared) | `npx vitest run` |
| `cvmatcher/` | umbrel-apps-cvmatcher (CV Matcher) | cvmatcher | 1.17.0 | Express + node:sqlite, React | `npx vitest run` |
| `streamscout/` | umbrel-apps-streamscout (StreamScout) | streamscout | 2.13.4 | plain JS node:http + node:sqlite, React | `npm test` (node --test) |
| `myparcels/` | umbrel-apps-myparcels (MyParcels) | myparcels | 0.10.0 | Express, 17TRACK / pkge.net | `npx vitest run` |
| `mycollections/` | umbrel-apps-mycollections (MyCollections) | mycollections | 0.6.1 | Express, Ollama or Claude vision | `npx vitest run` |
| `mypictures/` | umbrel-apps-mypictures (MyGallery) | mypictures | 0.6.1 | Express | `npx vitest run` |
| `myflights/` | umbrel-apps-myflights (MyTrips, formerly MyFlights) | myflights | 2.1.0 | Express | `npx vitest run` |
| `myvouchers/` | umbrel-apps-myvouchers (MyVouchers) | myvouchers | 1.0.0 | Express | `npx vitest run` |
| `mysongs/` | umbrel-apps-mysongs (MySongs; new, not installed yet) | mysongs | 1.0.0 | Express | `npx vitest run` |
| `mylingo/` | umbrel-apps-mylingo (MyLingo; new, not installed yet) | mylingo | 1.0.0 | Express, Gemini, Claude or Ollama | `npx vitest run` |
| `mykeys/` | umbrel-apps-mykeys (MyKeys; new, not installed yet) | mykeys | 1.0.0 | Express | `npx vitest run` |

Each app is published through the owner's Cloudflare tunnel (`<app>.pinheiroferreira.com`, see
`scripts/tunnel-route.mjs`). Ollama (Umbrel App Store app) is shared by CV Matcher, MyCollections and MyLingo.

App tiles: Pocket ID's **My apps** page (`/settings/apps`) replaced the Launcher app (retired December 2026).
Each app is an OIDC client in Pocket ID with its Launch URL set to `https://<app>.pinheiroferreira.com`; apps that
don't sign in with Pocket ID (MyFinances, StreamScout, Umbrel, Home Assistant, File Browser) are a client with
only a name, logo and Launch URL. A new app gets a tile by adding it there.

## Shared pieces

- **Installing on a phone**: each app has `manifest.webmanifest` with PNG icons from `node scripts/make-app-icons.mjs <public folder>` (run it
  again when an icon changes) and links it with `crossorigin="use-credentials"`, or Umbrel's login page answers instead.
  `tests/installable.test.ts` checks it. To test in Chromium use Playwright's `channel: "chromium"`: the default headless
  build reports no install errors for any page. The dashboard gets its missing app name from a small Cloudflare Worker
  (`scripts/dashboard-install/`).
- **Without internet**: MyTrips (planned trips, a choice in Settings) and MyVouchers (one by one) keep copies on the device.
  `web/public/sw.js`, `web/src/lib/saved.ts` and `web/src/components/saved.tsx` are the same in both (MyTrips is the source, `sync-ui-kit.mjs`
  copies them); MySongs has its own version (`lib/downloads.ts`). MyVouchers and MySongs can also keep everything (Settings → Without internet). Needs https. Copies open without signing in.
- **UI kit**: `app/web/src/components/kit`, `components/ui`, `lib/i18n.tsx` (the kit's own Portuguese) are the
  source; `node scripts/sync-ui-kit.mjs` copies them into every app. Never edit an app's copy of the kit.
- **Portuguese (pt-PT)**: each app's `web/src/lib/pt.ts` maps English text → European Portuguese. The DOM
  translator trims text before lookup; a sentence split by `<b>` or a `{variable}` in JSX won't translate,
  so use `t("… {x} …", { x })` for those. `python3 scripts/release/missing-pt.py <files>` (run inside
  `web/src`) lists English texts still missing a translation.
- **People**: every app has sign-up requests approved by an admin, admin and user roles, per-person data and
  an owner reset (a folder made in the app's data folder with Umbrel's Files app).
- **Phone notifications** (MyParcels, CV Matcher, StreamScout): ntfy and/or a Home Assistant webhook, per
  person, same checks in each app (`notify.ts` / `notify.js`).
- **Ollama calls** go through `ai/long-fetch.ts` (no 5-minute header timeout: Ollama answers one request at a
  time and may be busy with another app).
- **AI Queue** (`ai-queue/`, Umbrel app `umbrel-apps-ai-queue`): one shared line for Ollama. An app that uses
  Ollama computes its token in its `exports.sh` and gets `AI_QUEUE_URL`/`AI_QUEUE_TOKEN` in its compose; its
  `ai/queue.ts` sends Ollama calls there when the queue answers and Settings has the default Ollama address
  (see `ai-queue/README.md`, "Adding an app"). New apps that use Ollama should join it.
- **MyKeys** (`mykeys/`, Umbrel app `umbrel-apps-mykeys`): the API keys for all apps. An app asks for its keys every minute
  and keeps an encrypted copy; `server/src/mykeys/` is the same in every app (source: `mykeys/`). Connected: MyLingo,
  MyCollections, CV Matcher, MySongs, MyTrips, StreamScout, MyParcels and MyFinances. MyFinances and StreamScout store things
  their own way: their copies import a `host` file of their own, and the sync script writes StreamScout's without types.
  In MyFinances the key serves the first account's Taxes only; other people keep a key of their own. See `mykeys/README.md`,
  "Connecting an app". The owner asked on 1 January 2027 to publish it through the
  Cloudflare tunnel too. Port 8081 (the apps' door) never gets a route, and no app gets one before its first account exists.

## Release process (per app)

1. Make the change with tests (negative security tests too); typecheck, lint and tests pass.
2. `npm version X --no-git-tag-version` in the app folder.
3. Add the release at the top of `RELEASES` in `web/src/lib/changelog.ts` (only what a person would notice; a
   patch release joins its x.y entry instead of getting its own, see the rule at the top of that file) and in `CHANGELOG.md` (MyFinances
   has no CHANGELOG.md); add the Portuguese for the new texts and the release notes to `web/src/lib/pt.ts`.
4. Check the changed screens in a browser (Playwright), English and Portuguese, light and dark; alignment
   matters to the owner (no wrapped labels, rows lined up, nothing cut off).
5. Commit with a threat note in the message (see CLAUDE.md C-02) and push the working branch and `main`.
6. CI builds the multi-arch image. Then, from the repository root:
   `bash scripts/release/release.sh <image> <version> "<release notes>"`
   It waits for the image, pins it by digest in `umbrel-apps-<image>/`, commits and pushes the pin, and
   installs the update on the Umbrel (through the Umbrel MCP server configured in Claude Code). Run releases
   one at a time. If CI fails on a network timeout (npm, registry), re-run the failed job.

## Things to know

- The owner writes in English; the apps are en-GB and pt-PT (European Portuguese, not Brazilian).
- Never read the owner's private data in the apps (databases, ntfy topics, keys). Never put real secrets in
  code, tests, commits or chat.
- The 17TRACK carrier list host and semgrep.dev are blocked from the cloud sessions; don't work around that.
- GitHub: use `gh api` (REST) only; no pull requests unless asked.
- Recent open threads: StreamScout's “Where to watch” now merges services TMDB lists for a whole series into
  each aired season (2.13.4); check with the owner that RTP Play shows for “The Architect” in Portugal.
