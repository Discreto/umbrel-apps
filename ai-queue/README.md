# AI Queue

One line for Ollama, shared by your apps. Ollama answers one request at a time; when several apps use it
(CV Matcher, MyCollections, and any app added later), each one used to see only its own requests. With AI Queue
they all take turns in one line, and each app can show who is ahead of it.

- **Ollama's own API**: apps point their Ollama address at AI Queue and add their token. Generation requests
  (`POST /api/chat`, `/api/generate`, `/api/embed`, `/api/embeddings`) wait their turn; quick reads
  (`/api/tags`, `/api/show`, `/api/ps`, `/api/version`) and `/api/pull` go straight through. Ollama's other
  routes are refused.
- **Where am I?** `GET /queue/position?ticket=<the x-queue-ticket the app sent>` answers
  `{"position": 2, "ahead": ["CV Matcher", "MyCollections"], "waitingSeconds": 40}` (0 = running now).
- **Headers an app sends**: `Authorization: Bearer <token>` (required), `x-queue-ticket` (its own id for the
  request, 8 to 64 letters, digits, `-` or `_`), `x-queue-label` (its name for people, e.g. "CV Matcher") and
  `x-queue-model`.
- **The page** at `/` shows what is running and waiting (app, model and how long, never what was asked).

## Adding an app (Umbrel)

1. In the app's `exports.sh`, compute its token from the same label AI Queue uses:

   ```sh
   _ai_queue_key="$(derive_entropy "app-umbrel-apps-ai-queue-seed-client-key")"
   export APP_UMBREL_APPS_<APP>_AI_QUEUE_TOKEN="<app id>.$(printf "%s" "<app id>" | openssl dgst -sha256 -hmac "${_ai_queue_key}" | sed 's/^.* //')"
   unset _ai_queue_key
   ```

2. In its `docker-compose.yml`: `AI_QUEUE_URL: http://umbrel-apps-ai-queue_web_1:8080` and
   `AI_QUEUE_TOKEN: ${APP_UMBREL_APPS_<APP>_AI_QUEUE_TOKEN}`.
3. In the app: when both are set and `GET /health` answers, send Ollama calls to `AI_QUEUE_URL` with the
   headers above (see `mycollections/server/src/ai/queue.ts`); otherwise call Ollama directly.

## Outside Umbrel

See `app/docker-compose.yml`: set `CLIENT_KEY` (`openssl rand -hex 32`) and `OLLAMA_URL`, then print each app's
token with `docker compose exec web node server/dist/token.js <app id>`.

## Security notes

- Every request that reaches Ollama needs a valid app token (constant-time check, 30 failed tries per address
  in 10 minutes, then 429). The token never goes on to Ollama. The page and `/status.json` show only app names,
  models and times. Logs hold app, model, route and times, never tokens or request bodies.
- Only `OLLAMA_URL` (set by the package) is ever called, and only the routes listed above; redirects are refused.
- No database, no files: the line lives in memory. Read-only root file system, no capabilities, 128 MB.

## Development

```sh
npm ci && npm run typecheck && npm test
```
