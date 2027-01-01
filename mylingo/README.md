# MyLingo

Learn a language by talking: conversations and roleplays with an AI that corrects you as you go. Made in the spirit of apps
such as LingoChatAI, self-hosted on Umbrel, with its own name, texts and code.

- **Languages:** Dutch, English, Portuguese (Portugal), Spanish, French, German, Italian, at level A1 to C1. Mistakes are
  explained in English or Portuguese.
- **Roleplays:** 18 situations with three goals each (`server/src/shared/scenarios.ts`), free conversation, and your own.
- **Corrections** on every message, a translation or word meaning on request, ideas when you don't know what to say, and
  a look back at the end.
- **Voice:** answers are read aloud with the device's own voices. Speaking needs https (the public address), because
  browsers give the microphone only to secure pages.
- **Words** come back after 1, 3, 7, 16 and 35 days. A daily goal, a streak and milestones.

## The AI

Chosen by an admin in Settings → AI; nothing is sent anywhere before that.

| | Speed | Speaking | Where your texts go |
| --- | --- | --- | --- |
| Gemini (own key) | seconds | Gemini listens | Google |
| Claude (own key) | seconds | the browser's speech recognition | Anthropic |
| Ollama | slower | the browser's speech recognition | stay on your Umbrel |

AI requests are jobs in memory (`server/src/jobs.ts`): the page asks how they are going, so a slow model never runs into a
tunnel's time limit. What is asked and how answers are read is in `server/src/tutor.ts`. See
`docs/security/threat-model.md`.

## Run it

- Outside Umbrel: `docker compose -f app/docker-compose.yml up -d`, open http://<host>:8080, create your account.
- Development: `npm ci`, `npm run dev:server` (PORT 8080, DATA_DIR set) and `npm run dev:web`.
- Checks: `npm run typecheck`, `npm test`, `npm run build`.

Data lives in `DATA_DIR` (`mylingo.sqlite`, `secret.key`); on Umbrel `~/umbrel/app-data/umbrel-apps-mylingo/data`.
