# CV Matcher

Self-hosted help for **your own CV**, on Umbrel (or any Docker host). Add the jobs you're interested in, upload your CV, and see how well it meets each job's requirements: an **AI score from 0 to 100** and a **confidence level**, where **every rating is backed by quotes that the app checks against your CV**. Then improve the CV for that job and prepare for the interview.

## How it works

1. **Upload your CVs** once on the CVs page; its Overview shows each CV with its best match and your 10 best matches (PDF with selectable text, Word .docx or .txt, up to 16 MB).
2. **Select jobs**: press "Add to selected jobs" on any job feed posting, or add a job you found yourself. Paste the posting and set the requirements: one checkable requirement each, with a weight from 1 to 5 and an optional *must-have* flag. "Suggest criteria" drafts them from the posting, or upload a requirements file. You edit them before saving.
3. **Assess** one CV, or press "Assess all CVs": every CV is checked against the job, one after another in the background. The AI rates each requirement from 0 to 4 and must quote the CV. The app then:
   - checks every quote against the CV text (exact, near-exact or a matching sentence for local models; anything else is discarded and shown struck through);
   - **sets any rating with no quote found in the CV to 0**;
   - **calculates the score itself**: `100 × Σ(weight × rating/4) / Σ weight`. The AI's own opinion of the total is never used;
   - **calculates confidence** from the AI's own certainty × the share of its quotes found × how much text the CV had, capped at 30 when the CV seems to contain instructions aimed at the AI;
   - flags missing must-haves, skipped requirements and short or truncated CVs.
   If the AI missed or misjudged something, set **your own rating** per requirement and the score is worked out again.
4. **Improve** (per CV and job):
   - **Keyword check**, instant and without AI: the job's most important terms and whether your CV uses them, plus basic checks (length, sections, contact details, results in numbers).
   - **CV tips** (AI): concrete rewording in the job's terms, based only on what your CV already says. A "Now:" passage is only shown when it is really in your CV. Things the job asks that your CV doesn't show are marked "Add, only if true".
   - **Interview preparation** (AI): likely questions, why they'd ask them, talking points from your CV and questions you can ask them.

E-mail addresses and phone numbers are masked before the CV is sent to the AI.

## Job feed

CV Matcher can also look for jobs for your CVs. It searches fantastic.jobs (API key; jobs from 200,000+ company career pages, optionally LinkedIn and other job boards), Arbeitnow and Remotive with the titles of your jobs plus your own search words, in the countries you pick, scores the most promising postings against each CV with the AI, and shows matches from your minimum score and AI confidence (default 75 and 50%). Matches and postings can be filtered by search word. Set it up in Settings → Job feed.

## AI and privacy

- **Ollama (local, free):** install Ollama from the Umbrel App Store and pick it in Settings → AI. Your CV never leaves your Umbrel. On a CPU it takes several minutes per run; runs happen in the background, one at a time.
- **Anthropic (cloud):** faster and more accurate. Each run sends the CV text (contact details masked) and the job to Anthropic's API. Your key is stored encrypted.
- Settings → Your data lets you export everything or delete it all.

## Install

**Umbrel:** install it from the umbrel-apps community store (package `umbrel-apps-cvmatcher/` at the repository root). Open the app, create your account and **save the 10 recovery codes**.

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
npm test
git config core.hooksPath .githooks   # gitleaks + type check before each commit
```

## Release

1. Bump `version` in `package.json` (the image tag comes from it), add the release to `web/src/lib/changelog.ts` and `CHANGELOG.md`.
2. Push to `main`. `.github/workflows/build-cvmatcher.yml` at the repository root tests, scans, builds amd64 and arm64, pushes `ghcr.io/discreto/cvmatcher:<version>`, signs it and prints the `tag@digest` in the run summary.
3. Pin it: `scripts/pin-images.sh ghcr.io/discreto/cvmatcher <version> <digest>` writes it into both compose files. Bump `version` and `releaseNotes` in `umbrel-apps-cvmatcher/umbrel-app.yml` in the same commit.

## Look and feel

The UI uses the shared UI kit of the umbrel-apps store (MyFinances is the source): the same app frame, cards, dropdowns and sign-in screens as MyFinances and StreamScout. Don't edit `web/src/components/ui`, `web/src/components/kit`, `web/src/styles/theme.css` or `web/src/lib/{theme,toast,utils}` here; change them in `app/web` and run `node scripts/sync-ui-kit.mjs` from the repository root.

## Security

This repo follows `CLAUDE.md` and `SECURITY-BASELINE.md`. See `docs/security/threat-model.md` and `docs/security/compliance.md`. Open items are listed at the top of the compliance file.
