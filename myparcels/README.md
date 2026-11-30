# MyParcels

Self-hosted package tracking for Umbrel (or any Docker host). Add a tracking number and MyParcels follows the
package for you, with PostNL, DHL and many other carriers through [pkge.net](https://business.pkge.net) (free plan: 50 packages a month) or [17TRACK](https://www.17track.net).

## How it works

1. **Connect 17TRACK.** Make a free account at 17track.net, create an API key and add it in Settings. The key
   is checked first (by reading your quota), then stored encrypted.
2. **Add a package:** tracking number, what it is and the shop. PostNL and DHL numbers are recognised from their
   shape; others are recognised by 17TRACK. For PostNL, add your postcode to get every detail.
3. **Follow it.** Packages are grouped: delivered (to confirm), arriving today, needs attention, on the way and
   waiting for the first scan. Open one for every tracking update in order. Packages on the way are checked
   every few hours (2-48, your choice); delivered ones once a day until you confirm them.
4. **Confirm you received it.** The package moves to the archive and 17TRACK stops tracking it. Restore it if you
   confirmed it by mistake.

Only tracking numbers (and the postcode you enter for PostNL) are sent to 17TRACK. Everything else stays in a
SQLite database on your Umbrel. Settings → Your data exports everything as JSON or deletes it all.

## Install

**Umbrel:** install it from the umbrel-apps community store (package `umbrel-apps-myparcels/`). Open the app,
create your account and **save the 10 recovery codes**.

**Plain Docker:**

```sh
docker compose -f app/docker-compose.yml up -d
# open http://<host>:8080
```

**Development:**

```sh
npm ci
npm run dev:server   # API on :8080 (DATA_DIR defaults to /data; set it, see .env.example)
npm run dev:web      # UI on :5173, proxied to the API
npm test             # uses a fake 17TRACK; no network needed
```

## Release

1. Bump `version` in `package.json` (the image tag comes from it), add the release to `web/src/lib/changelog.ts` and `CHANGELOG.md`.
2. Push to `main`. `.github/workflows/build-myparcels.yml` tests, scans, builds amd64 and arm64, pushes `ghcr.io/discreto/myparcels:<version>`, signs it and prints the `tag@digest`.
3. Pin it in `app/docker-compose.yml` and `../umbrel-apps-myparcels/docker-compose.yml`, and bump `version` and `releaseNotes` in `../umbrel-apps-myparcels/umbrel-app.yml` in the same commit.

The UI uses the shared UI kit of the umbrel-apps store (MyFinances is the source). Don't edit `web/src/components/ui`, `web/src/components/kit`, `web/src/styles/theme.css` or `web/src/lib/{theme,toast,utils}` here; change them in `app/web` and run `node scripts/sync-ui-kit.mjs` from the repository root.
