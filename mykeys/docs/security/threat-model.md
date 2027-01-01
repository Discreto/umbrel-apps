# MyKeys threat model

MyKeys holds the API keys of all apps, so it is the most valuable target in the store: a stolen key can cost money.

- **Entry points:** on port 8080 (behind Umbrel's proxy) `/api/keys*`, `/api/found/*`, `/api/data/delete-all`,
  `/api/settings/public-address`, `/api/security/events`, `/api/auth/*`, `/api/admin/*`, `/health`. All but `/health` and
  sign-in need a session; state changes pass the CSRF guard. On port 8081 (Docker network only) `POST /v1/sync`.
- **Trust boundaries:** the browser; the shared Docker network, treated as hostile; each app's container; the services a
  key is tried at (Google, Anthropic, SerpApi, TMDB).
- **Data:** the keys; which apps use them; the keys found in apps, waiting for a decision. Nothing about the keys leaves
  the Umbrel, except a key going to its own service to be tried when it is added.
- **Abuse cases and mitigations:**
  - Reading keys through the page: no route returns a key, and there is no export. The page gets the last four
    characters (two for a short key). Every `/api/keys` and `/api/found` route is for admins only.
  - Changing keys with a stolen session: every change needs a recent password.
  - Another container asking for an app's keys: each app has its own secret, HMAC(client key, app id), which is never
    sent. Without it a question can't be made and an answer can't be read. An app gets only the services on its list,
    and only the keys its switch allows.
  - Another container pretending to be MyKeys: the app accepts only a box made with its own secret for this very
    question; anything else changes nothing in the app.
  - Listening on the network, or repeating a question: boxes are AES-256-GCM with a key per direction; app, direction and
    nonce are authenticated. A question is accepted once and for five minutes.
  - Reaching port 8081 from a browser: no one publishes it. Requests with an `Origin` or `Sec-Fetch-Site` header are 404.
  - Flooding port 8081: 120 questions a minute per address, 32 KB a question, 50 connections, short timeouts;
    refusals are logged up to 30 in ten minutes.
  - A hacked app: it has its own secret and the keys it may use, no more. It can offer a false key, but a found key does
    nothing until an admin uses it. The page shows which app it came from.
  - Losing keys in the move: an app lets go of its own key only when the answer says it is kept here. When MyKeys was
    installed anew, apps offer their copies again instead of erasing them (`home` in the answer).
  - Stolen data folder or backup: keys are AES-256-GCM under a key derived from the Umbrel's seed (`SECRET_KEY`), which
    isn't in the folder. Outside Umbrel `secret.key` is in the folder: protect it.
  - SSRF: the hosts a key is tried at are fixed in code. An app's MyKeys address comes from its package only.
  - Logs hold the service, the app and the kind of event: never a key or its ending.
- **Accepted:** an app needs its keys to work, so whoever controls an app's container can read that app's keys. On Umbrel, every
  app's `exports.sh` can derive the client key from the device seed: installed apps' packages are trusted, as they
  are for all secrets on Umbrel. Keys for other services than the four above are checked by their form only. SerpApi
  and TMDB take a key in the address; it goes over TLS and is never logged here.
