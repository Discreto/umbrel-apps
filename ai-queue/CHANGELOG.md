# Changelog

## 1.0.1 (2026-12-27)

- The page can be installed on a phone (Chrome on Android: ⋮ menu, Install app): it has a web app manifest, PNG icons and an Apple touch icon. They join the fixed list of files served; the page's policy allows its own manifest (`manifest-src 'self'`).

## 1.0.0 (2026-12-10)

- First release: an Ollama-compatible front door that puts every app's AI requests in one line. POST /api/chat, /api/generate, /api/embed and /api/embeddings wait their turn and go to Ollama one at a time; /api/tags, /api/show, /api/ps, /api/version and /api/pull pass straight through; Ollama's other routes (delete, copy, create, push) are refused.
- Each app has its own token, `<app id>.<HMAC-SHA256(CLIENT_KEY, app id)>`, computed on Umbrel in each package's exports.sh from the device seed, so nothing is copied by hand and a new app joins with two lines in its package.
- GET /queue/position?ticket=… tells an app where its own request stands and which apps are ahead (another app's tickets can't be looked up).
- The page shows what is running and waiting (app, model, how long), in English (UK) and Portuguese (Portugal), light and dark. It needs no sign-in: it has nothing private on it and nothing to change.
- Request bodies are streamed to Ollama when their turn comes, never held while they wait. Limits: 24 waiting (8 per app), 6 hours waiting, 3 hours running, 96 MB per request.
