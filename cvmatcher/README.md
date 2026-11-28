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

## Privacy: read this before using it on real candidates

- Each assessment sends the CV text (with contact details masked) and the criteria to **Anthropic's API**. You add your own key in Settings, where it is stored encrypted.
- CVs are personal data. Tell candidates you use this tool, have a lawful basis, and have a data processing agreement with Anthropic. Set a retention period in Settings (default: 180 days).
- Under the **EU AI Act**, AI used to screen job applications is a high-risk use. The human sign-off is built in, but meaningful oversight is up to the people using it.

## Install

**Umbrel:** add the package in `umbrel/cv-matcher/` to your community app store or umbrel-apps fork. Open the app, create your account and **save the 10 recovery codes**.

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

1. One time only: `scripts/pin-base-image.sh`, which writes the real `node:22-alpine` digest into the Dockerfile.
2. Replace `OWNER` in `umbrel/cv-matcher/*` and `app/docker-compose.yml` with your GitHub user.
3. Tag `v1.0.0` and push. CI tests, scans, builds amd64 and arm64, pushes to GHCR, scans the pushed image, signs it and prints the `scripts/pin-images.sh` diff. Commit that diff.

## Security

This repo follows `CLAUDE.md` and `SECURITY-BASELINE.md`. See `docs/security/threat-model.md` and `docs/security/compliance.md`. Open items are listed at the top of the compliance file.
