# Changelog

## 1.24.0 (2027-01-01)

- Keys can come from the app MyKeys: `server/src/mykeys/` asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409). Without MyKeys nothing changes.
- A key arriving from MyKeys never switches the AI on or over: CVs go to Anthropic only after an admin chooses Claude. Settings → AI offers Claude when there is a key and Ollama when it answers.

## 1.23.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- Home opens with the job your CVs fit best, with its score and the requirements met.
- Web app only: no server, API or data change.

## 1.22.2 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 1.22.1 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 1.22.0 (2026-12-10)

- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 1.21.1 (2026-12-10)

- Uses the new AI Queue app (ai-queue/, its own Umbrel app) when it is installed and Settings → AI has the default Ollama address: scoring calls go through it with this app's own token (AI_QUEUE_TOKEN, derived per install in exports.sh), labelled "CV Matcher", so other apps can show it ahead of them. Such a call may take up to 3 hours, waiting included (straight to Ollama it stays 15 minutes). Without AI Queue, Ollama is called directly as before.

## 1.21.0 (2026-12-10)

- The job feed looks for new jobs once a night, between 00:00 and 06:00, instead of a little every hour. Scoring stops at 06:00 and what's left is scored the next night, so the AI (one request at a time on Ollama) is free for your other apps during the day.
- The night follows your time zone: the app takes it from an admin's browser the first time, and you can change it in Settings → Job feed. The daily AI limit now resets at local midnight.
- "Look for new jobs" on the Job feed page still runs straight away when you press it.

## 1.20.1 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 1.20.0 (2026-12-09)

- Settings → APIs: the Anthropic and fantastic.jobs keys in one list, the same as in the other apps. An Anthropic key is still tried before it is saved.
- Adding a key no longer switches the AI provider: choose Claude or Ollama under AI provider. Keys you saved before keep working.

## 1.19.0 (2026-12-09)

- Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before. The notification code is now shared by CV Matcher and MyParcels (scripts/sync-ui-kit.mjs).

## 1.18.1 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.

## 1.18.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 1.17.0 (2026-12-03)

- Selected job cards line up: the score, title, requirements line, summary, bar, posting button and figures sit level across a row, whatever the text length.
- Home lists your selected jobs best match first; the ring now says “match”.
- Jobs you add yourself can have a link to the posting (https), with an Open posting button on their card.
- A posting you add to your selected jobs leaves the job feed (both All postings and the matches).
- Each job has an Application box: tick “I applied” (the date is kept), and archive it with how it ended: got the job, not successful, I withdrew, didn't apply or position closed.
- New Archive tab with your archived jobs, last first; open one and press Bring back to put it on Home again.
- Notifications: get a message on your phone (ntfy or Home Assistant) when the job feed finds a match for one of your CVs. Set it up in Settings → Notifications.
- Local AI waits its turn when Ollama is busy with another app, instead of stopping after five minutes with “Ollama isn't answering”.

## 1.16.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Each person has their own jobs and CVs and sees only those. What was already in the app now belongs to the first account.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- The AI provider and the job feed settings are for admins; everyone sees the job feed matches of their own CVs.
- Settings → Your data exports and deletes only your own jobs and CVs.

## 1.15.3 (2026-12-02)

- View CV works on phones: the PDF is drawn page by page in the app, instead of relying on the browser's PDF viewer (phone browsers showed a broken-file icon).
- If a PDF can't be drawn, the window says so and points to Download original and the text tab.

## 1.15.2 (2026-12-02)

- Assessments, CV tips and interview preparation keep updating through short connection drops instead of stopping.
- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 1.15.1 (2026-12-02)

- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 1.15.0 (2026-12-02)

- AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).
- Assessing, CV tips, interview preparation and the job feed's scoring all use it; the feed counts down the whole run from the time per posting.

## 1.14.0 (2026-12-02)

- Home is simpler: your CVs with View CV, the file, rename and delete, and adding a CV in the same place (no separate Manage CVs tab). The top 10 matches and the best-match details are gone from Home.

## 1.13.0 (2026-12-01)

- Feed runs in the background with progress, stop (AbortSignal through the AI clients), hourly scoring batches.
- Work queue stop/stop-all routes; inline PDF view; Home merges CVs and selected jobs; location filter.

## 1.12.1 (2026-11-30)

- Setup: displayName optional (defaults to the username); the form asks only username + password.

## 1.12.0 (2026-11-30)

- Public address setting (GET/PUT /api/settings/public-address, PUT needs a recent password): page
  navigations (GET/HEAD, Sec-Fetch-Mode navigate or Accept text/html, not /api or /health) through
  another host are redirected (302) to the owner's https origin with the same path. Never when the
  request came through Cloudflare (cf-ray, cf-connecting-ip, CDN-Loop), already on that host, or with
  ?local. Target only from the setting (no open redirect); "//" paths become "/".

## 1.11.0 (2026-11-30)

- Desktop layout: html/body/#root pinned to the window height with overflow hidden (≥ 64rem), so only
  the content area scrolls, also where svh is computed shorter than the window.
- Sidebar: best CV score badge and origin (job feed / added by you) per selected job.
- Job feed: Matches tab removed; All postings sortable by best CV score (kept in localStorage).

## 1.10.0 (2026-11-30)

- POST /api/jobs/from-posting {postingId}: creates a selected job from a job feed posting (text,
  requirements of the best match as criteria, that match copied as the first assessment when the
  criteria line up); once per posting (unique index, migration 5 adds posting_id, source, company,
  location, url to jobs). GET /api/jobs returns each job's best CV for the cards.
- Overview no longer lists a feed match twice once its posting is a selected job.
- "Other opportunities" renamed "Selected jobs"; rail labels centred (shared UI kit).

## 1.9.0 (2026-11-30)

- GET /api/overview (CVs with best match, language, words; top 10 over latest own-opportunity
  assessments and job feed matches above the thresholds) and GET /api/candidates/:id/text for the
  in-app CV pop-up (text rendered as text; the file stays a download).
- CVs page with Overview / Manage CVs tabs; menu order CVs, Job feed, Other opportunities.

## 1.8.0 (2026-11-30)

- CV library: candidates no longer belong to a job (migration 4 rebuilds candidates and cv_insights
  with foreign keys off, merges copies with the same text into the oldest, keeps assessments, CV help
  and posting matches; foreign_key_check before commit). Orphan upload files removed at start-up.
- Routes: GET/POST /api/candidates, PATCH /api/candidates/:id, POST /api/jobs/:id/assess-all,
  /api/jobs/:jobId/candidates/:id/{assess,improve,improve/:kind}. Removed other-cvs, candidates/from,
  assess-status. Background work queue (one at a time, max 200 waiting); the job feed yields to it.
- Job feed: lenient quote matching for local models, configurable minimum score (50-100, default 75)
  and confidence (0-100, default 50), search-word tags and filter.

## 1.7.1 (2026-11-30)

- Assess is only disabled while something is running: with unsaved changes it saves the job first;
  without saved criteria it explains and scrolls to the criteria.

## 1.7.0 (2026-11-29)

- Improve page per CV + job: keyword check (no AI, no regex on untrusted text), CV tips and interview
  preparation (AI, zod-validated; tip passages only kept when found in the CV). Stored in cv_insights
  (migration 3), deleted with the CV and by delete-all, in the full export. Local runs in the background,
  one at a time together with assessments.
- Removed: retention job and setting, sign-off route and decision UI, CSV export per job. Own-CV wording.

## 1.6.0 (2026-11-29)

- Job source fantastic.jobs (GET https://data.fantastic.jobs/v1/active-ats, optionally active-jb;
  Authorization: Bearer key; title/location joined with OR; description_format=text; limit = most jobs
  per search; time_frame 7d on the first search, then 24h/7d with date_created_gte = last search - 2 h).
- Adzuna and Jooble removed (settings and saved keys deleted on the next save). 36 countries.

## 1.5.0 (2026-11-29)

- Job feed: countries[] (1-6, Adzuna codes; the old single country carries over) instead of one
  country. Adzuna per country, Jooble per country (or the typed city), Arbeitnow/Remotive postings
  filtered by location (country names, main cities and regions like Europe/EMEA/APAC; remote and
  worldwide always fit).

## 1.4.0 (2026-11-29)

- GET /api/jobs/:id/other-cvs and POST /api/jobs/:id/candidates/from {candidateId}: add a CV from
  another job (own copy of the file, original created_at kept for retention; duplicates refused).

## 1.3.2 (2026-11-29)

- PUT /api/assessments/:id/ratings: your own 0-4 rating per requirement; score recomputed with the
  same formula, criteria marked setByYou, must-have flags refreshed; event assessment_adjusted.
- Local model answers normalised before validation (confidence 0-100 -> 0-1, rating rounded and
  clamped, evidence as array, missing fields defaulted) instead of being dropped as skipped.
- findSentenceFor (local models only): a paraphrase is matched to the CV sentence holding at least
  70% of its meaningful word stems (3+), shown as a close match.
- ai_assessment log events include counts: met, zeroedNoEvidence, skipped, approximateQuotes,
  unreadable (no CV text).

## 1.3.1 (2026-11-29)

- GET /api/jobfeed returns ai {provider, model}; Job feed and Jobs texts follow the chosen provider.

## 1.3.0 (2026-11-29)

- Local (Ollama) assessments ask one requirement per call (CV first for prompt-cache reuse,
  ~700 output tokens each) and the summary is built from the ratings.
- findNearQuote: a quote with at least 85% of its words (4+) in a CV passage of about the same
  length is verified as that real passage (approximate: true), instead of zeroing the rating.
- Suggested Ollama models: qwen3:8b, qwen2.5:7b, qwen3:4b, gemma3:4b, plus any library name;
  think: false for qwen3/deepseek-r1/magistral.
- The sign-off/decision step is gone from the UI (older signed-off records still show); the
  assessment shows "Requirements met" (and must-haves) next to the match score.

## 1.2.3 (2026-11-29)

- The CV list returns the running local assessment (localBusy); the Job page picks it up again
  after you leave and come back, and disables other Assess buttons while it runs. Clearer 409
  messages ("already being assessed" / "busy with <CV>").

## 1.2.2 (2026-11-29)

- Ollama chat is streamed (stream: true, NDJSON joined in memory, 2 MB cap). Non-streamed calls hit
  Node fetch's 5-minute headers timeout on a CPU (Ollama log: 500 after exactly 5m0s, ~5.6 tokens/s,
  3,383 prompt tokens, 1,100+ generated), reported as "Ollama could not be reached".

## 1.2.1 (2026-11-29)

- Upload requirements: POST /api/jobs/:id/requirements-file (PDF/DOCX/TXT, same type checks and
  size limit as CVs, not stored). The text fills the posting; requirement bullets (and lines under
  "Requirements"-style headings, EN/NL/PT) become suggested criteria; nice-to-haves weight 1.
- Ollama: options.num_gpu = 0 unless "Use the graphics card" is on (Intel HD 4600 via Vulkan:
  "does not support 16-bit storage", model failed to load). Ollama's own error text is shown.

## 1.2.0 (2026-11-29)

- Local AI with Ollama as a second provider (Settings → AI provider): connect to the Ollama address
  (default http://ollama_ollama_1:11434 on Umbrel), list and download models (background pull with
  progress), and switch assessments, criteria suggestions and the job feed to the local model.
  Structured output through Ollama's JSON-schema "format"; answers are validated like Claude's.
- Assessments with a local model run in the background (one at a time) and the page polls
  /api/candidates/:id/assess-status, so slow CPU runs aren't cut off by proxies.

## 1.1.1 (2026-11-29)

- Job feed: an All postings view with every posting from the last 14 days and each CV's score and confidence.

## 1.1.0 (2026-11-29)

- Job feed: fetches postings from Adzuna and Jooble (free keys) and Arbeitnow and Remotive (no key), searching with the titles of jobs that have CVs plus your own words.
- A word-overlap pre-filter picks the most promising postings per CV; each is scored by one AI call that lists the posting's requirements and rates the CV on them with quotes. The score and confidence are calculated by the same code as assessments, so quotes that aren't in the CV count for nothing.
- Shown only when score >= 75 and confidence >= 75, per CV. Postings with text aimed at the AI are skipped. A daily cap on AI calls; a posting is never scored twice for the same CV; postings are forgotten after 30 days.
- Optional daily automatic run. Job-site keys are stored encrypted; changing them asks for your password again.
- Export includes the feed matches; delete-all removes them.

## 1.0.0 (unreleased)

- First version: jobs with weighted criteria (with AI suggestions from the posting), CV upload (PDF, .docx, .txt), AI draft assessments with quotes checked against the CV, a score calculated by the app, a confidence level, prompt-injection warnings and a required human sign-off.
- Own account with Argon2id, recovery codes, session management, re-authentication for critical actions and a security activity log.
- Retention-based deletion, full JSON export, a CSV export per job and delete-all.
- Umbrel package and plain Docker Compose file. CI with tests, npm audit, semgrep, gitleaks, a multi-arch build, trivy, SBOM and cosign.
