# MyKeys

One place for the API keys the apps in this store use. Add a key once; each app then offers the services that have one,
next to the local tools such as Ollama.

- **Keys:** the list of services is fixed in `server/src/shared/services.ts`, with the apps that can use each one.
- **Found in your apps:** a key saved in an app before MyKeys was there is offered here. Until someone decides, the app
  goes on using it.
- **Apps keep a copy:** encrypted, so they work when MyKeys is stopped. Removing a key here removes it from the apps
  within a minute.
- **Adding a key never switches an app.** What an app uses is chosen in that app.

Its page can be published through the tunnel, once the account exists; port 8081 (the apps' door) never is.

## How an app gets its keys

`POST /v1/sync` on port 8081, which Umbrel's proxy doesn't know and nothing publishes. Every minute an app sends a
question with the keys it still has of its own, and gets the keys it may use. Both are AES-256-GCM boxes under a secret that only MyKeys and
that app can compute (`server/src/mykeys/seal.ts`); the secret itself is never sent. See `docs/security/threat-model.md`.

## Connecting an app

1. Add the app and its services to `APPS` in `server/src/shared/services.ts`.
2. Add it to the MyKeys list in `scripts/sync-ui-kit.mjs`, which copies `server/src/mykeys/` to the app.
3. In the app: read keys with `sharedKey()` before its own, refuse changes while `myKeysState().managed`, call
   `forgetShared()` when a key is entered in the app, and start a `MyKeysLink` (see `mylingo/server/src/index.ts`).
4. In its package: the token in `exports.sh`, and `MYKEYS_URL` and `MYKEYS_TOKEN` in `docker-compose.yml` (see
   `umbrel-apps-mylingo/`).

## Run it

- Outside Umbrel: `docker compose -f app/docker-compose.yml up -d`, open http://<host>:8080, create your account.
- Development: `npm ci`, `npm run dev:server` (see `.env.example`) and `npm run dev:web`.
- Checks: `npm run typecheck`, `npm test`, `npm run build`.

Data lives in `DATA_DIR` (`mykeys.sqlite`, `secret.key`); on Umbrel `~/umbrel/app-data/umbrel-apps-mykeys/data`.
