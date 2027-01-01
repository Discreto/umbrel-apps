# Changelog

## 1.0.0 (2027-01-01)

- Keys for 14 services in one place, stored encrypted and never shown again. Gemini, Claude, SerpApi and TMDB keys are tried before they are saved.
- Apps ask for their keys every minute at `POST /v1/sync`, on a port of its own. Questions and answers are AES-256-GCM boxes under a secret per app.
- Keys saved in the apps themselves are offered here. Using one shares it; until then the app keeps it.
- A switch per key and app, and a page that shows which apps are connected.
- The shared UI kit and sign-in of the other apps; English (UK) and Portuguese (Portugal).
