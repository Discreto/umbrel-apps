# CV Matcher

Self-hosted CV screening for Umbrel (or any Docker host). Upload CVs to a job, and get an **AI draft score from 0 to 100** and an **AI confidence level**. **Every rating is backed by quotes that the app checks against the CV.** A person reviews each CV and signs off the decision.

## How it works

1. **Create a job.** Paste the posting and set the criteria: one checkable requirement each, with a weight from 1 to 5 and an optional *must-have* flag. "Suggest criteria" drafts them from the posting. You edit them before saving.
2. **Upload CVs.** PDF with selectable text, Word .docx, or .txt, up to 16 MB each. Scanned image-only PDFs give no text (there's no OCR), and they're flagged.
3. **Run the assessment.** The AI rates each criterion from 0 to 4 and must quote the CV word for word. The app then:
   - checks every quote against the CV text (case, spacing and punctuation are ignored; every letter and digit must match in order);
   - **sets any rating with no quote found in the CV to 0**, and shows the discarded quotes struck through;
   - **calculates the score itself**: `100 × Σ(weight × rating/4) / Σ weight`. The AI's own opinion of the total is never used;
   - **calculates confidence** from the AI's per-criterion confidence × the share of its quotes found in the CV × how much text the CV had. It is capped at 30 when the CV seems to contain instructions aimed at the AI. High ≥ 75, Medium ≥ 50, otherwise Low;
   - flags missing must-haves, skipped criteria, short or truncated CVs and suspected prompt injection.
4. **A human signs off.** The reviewer sees each quote highlighted in the CV text, then chooses a decision (advance, hold, needs info, do not advance) and a final score. They must confirm they read the CV. If they change the score, they must give a reason. Their name and the time are recorded, and the record locks. Until then, every assessment shows "Awaiting human review".

E-mail addresses and phone numbers are masked before the CV is sent to the AI. The prompt tells the model to ignore name, age, gender, nationality, religion, health, family status and other protected characteristics.

## Job feed

CV Matcher can also look for jobs for the CVs you uploaded. It searches fantastic.jobs (API key; jobs from 200,000+ company career pages, optionally LinkedIn and other job boards), Arbeitnow and Remotive with the titles of your jobs plus your own search words, in the countries you pick, scores the most promising postings against each CV with the AI, and shows only matches with a score of 75 or more and 75% confidence or more. Set the job sites, location, a daily limit on AI calls and an optional daily run in Settings → Job feed.

## Privacy: read this before using it on real candidates

- Each assessment sends the CV text (with contact details masked) and the criteria to **Anthropic's API**. You add your own key in Settings, where it is stored encrypted.
- CVs are personal data. Tell candidates you use this tool, have a lawful basis, and have a data processing agreement with Anthropic. Set a retention period in Settings (default: 180 days).
- Under the **EU AI Act**, AI used to screen job applications is a high-risk use. The human sign-off is built in, but meaningful oversight is up to the people using it.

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

1. Bump `version` in `umbrel-apps-cvmatcher/umbrel-app.yml` (and `package.json`), add the release to `web/src/lib/changelog.ts` and `CHANGELOG.md`.
2. Push to `main`. `.github/workflows/build-cvmatcher.yml` at the repository root tests, scans, builds amd64 and arm64, pushes `ghcr.io/discreto/cvmatcher:<version>`, signs it and prints the `tag@digest` in the run summary.
3. Pin it: `scripts/pin-images.sh ghcr.io/discreto/cvmatcher <version> <digest>` writes it into both compose files. Commit that.

## Look and feel

The UI uses the shared UI kit of the umbrel-apps store (MyFinances is the source): the same app frame, cards, dropdowns and sign-in screens as MyFinances and StreamScout. Don't edit `web/src/components/ui`, `web/src/components/kit`, `web/src/styles/theme.css` or `web/src/lib/{theme,toast,utils}` here; change them in `app/web` and run `node scripts/sync-ui-kit.mjs` from the repository root.

## Security

This repo follows `CLAUDE.md` and `SECURITY-BASELINE.md`. See `docs/security/threat-model.md` and `docs/security/compliance.md`. Open items are listed at the top of the compliance file.
