/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.18.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "1.17.0", date: "2026-12-03", title: "Archive, applied and match alerts",
    summary: "Track applications, archive jobs and hear about new matches.",
    items: [
      "Selected job cards line up: the score, title, requirements line, summary, bar, posting button and figures sit level across a row, whatever the text length.",
      "Home lists your selected jobs best match first; the ring now says “match”.",
      "Jobs you add yourself can have a link to the posting (https), with an Open posting button on their card.",
      "A posting you add to your selected jobs leaves the job feed (both All postings and the matches).",
      "Each job has an Application box: tick “I applied” (the date is kept), and archive it with how it ended: got the job, not successful, I withdrew, didn't apply or position closed.",
      "New Archive tab with your archived jobs, last first; open one and press Bring back to put it on Home again.",
      "Notifications: get a message on your phone (ntfy or Home Assistant) when the job feed finds a match for one of your CVs. Set it up in Settings → Notifications.",
      "Local AI waits its turn when Ollama is busy with another app, instead of stopping after five minutes with “Ollama isn't answering”.",
    ],
  },
  {
    version: "1.16.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own jobs and CVs and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "The AI provider and the job feed settings are for admins; everyone sees the job feed matches of their own CVs.",
      "Settings → Your data exports and deletes only your own jobs and CVs.",
    ],
  },
  {
    version: "1.15.3", date: "2026-12-02", title: "View CV on phones",
    summary: "CVs as PDF now show on phones too.",
    items: [
      "View CV works on phones: the PDF is drawn page by page in the app, instead of relying on the browser's PDF viewer (phone browsers showed a broken-file icon).",
      "If a PDF can't be drawn, the window says so and points to Download original and the text tab.",
    ],
  },
  {
    version: "1.15.2", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "Assessments, CV tips and interview preparation keep updating through short connection drops instead of stopping.",
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "1.15.1", date: "2026-12-02", title: "Tidier forms",
    summary: "Forms line up in every app.",
    items: [
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "1.15.0", date: "2026-12-02", title: "AI countdown",
    summary: "Every AI wait shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
      "Assessing, CV tips, interview preparation and the job feed's scoring all use it; the feed counts down the whole run from the time per posting.",
    ],
  },
  {
    version: "1.14.0", date: "2026-12-02", title: "A simpler Home",
    summary: "Just your CVs and your selected jobs.",
    items: [
      "Home is simpler: your CVs with View CV, the file, rename and delete, and adding a CV in the same place (no separate Manage CVs tab). The top 10 matches and the best-match details are gone from Home.",
    ],
  },
  {
    version: "1.13.0", date: "2026-12-01", title: "Job feed you can follow and stop, and one Home",
    summary: "The job feed shows its progress and every match as it's found, can be stopped, and CVs and selected jobs share one Home screen.",
    items: [
      "Job feed: “Scoring 3 of 12”, each match appears as soon as it's scored, and Stop ends the run (what's scored stays).",
      "Automatic search: postings fetched once a day, scored a little every hour, so the AI never gets stuck on one long run.",
      "Stop an assessment, CV tips or interview preparation; Stop all for a job.",
      "Job feed ordered by best match, with a location filter.",
      "Home: your CVs, selected jobs and top 10 matches on one screen.",
      "View CV: PDF CVs show as the PDF itself; Word and text CVs can be printed or saved as PDF.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "1.12.1", date: "2026-11-30", title: "Simpler account creation",
    summary: "Creating the account asks only for a username and password, the same as your other apps.",
    items: ["The \"Your name\" field is gone; nothing else changes for your account."],
  },
  {
    version: "1.12.0", date: "2026-11-30", title: "Open the app through your own address",
    summary: "Settings → Public address: enter the address you publish the app at (for example a Cloudflare tunnel) and opening the app from Umbrel takes you there.",
    items: [
      "Settings → Public address: enter your https address, e.g. https://app.yourdomain.com.",
      "With the option on, opening the app from Umbrel or another local link goes to that address.",
      "If the tunnel is ever down, add ?local to the local address to stay on your network.",
    ],
  },
  {
    version: "1.11.0", date: "2026-11-30", title: "One scrollbar, and the job feed sorted by CV score",
    summary: "The menu stays still with a single scrollbar, the side panel shows each selected job's score, and the job feed lists all postings, sortable by the best CV match.",
    items: [
      "One scrollbar: on a computer only the content scrolls; the menu and side panel stay where they are.",
      "Side panel: each selected job shows your best CV's score in colour and whether you added it yourself or from the job feed.",
      "Job feed: the Matches tab is gone. All postings can be ordered by the best CV match score, and the order is remembered.",
    ],
  },
  {
    version: "1.10.0", date: "2026-11-30", title: "Move job feed jobs to Selected jobs",
    summary: "Other opportunities is now Selected jobs: add any posting from the job feed to it, also ones that aren't a match, and see them as cards like the overview.",
    items: [
      "Job feed: \"Add to selected jobs\" on every posting, under Matches and All postings. Its text and requirements come along, and the best CV's score too, so nothing needs to run again.",
      "Selected jobs: each job as a card with your best CV, requirements met, AI confidence and where it came from.",
      "A selected job shows its company, location and a link to the posting.",
      "Menu labels are centred and fit their space.",
    ],
  },
  {
    version: "1.9.0", date: "2026-11-30", title: "Overview of your CVs and best matches",
    summary: "CVs come first, with an overview of every CV and your 10 best matches. Read a CV in a pop-up, and Jobs is now called Other opportunities.",
    items: [
      "Overview: a card per CV with its best match, and your top 10 matches over the job feed and your other opportunities: score ring, requirements met, partly met and missing, AI confidence.",
      "View CV: read a CV's text in a pop-up, from the overview, the CV list or an opportunity.",
      "New menu order: CVs, Job feed, Other opportunities (the jobs you found yourself).",
      "Each CV shows its language and length.",
    ],
  },
  {
    version: "1.8.0", date: "2026-11-30", title: "One CV list, every job checked against all your CVs",
    summary: "Upload each CV once on the new CVs page. Jobs you add are checked against all of them, and the job feed can be filtered by search word.",
    items: [
      "New CVs page: upload, rename and delete your CVs in one place. CVs you had added to several jobs are merged into one, with all their results kept.",
      "Jobs are the ones you found yourself. \"Assess all CVs\" checks every CV against the job; runs wait in line and finish one by one in the background.",
      "Job feed: filter matches and postings by search word. Every posting that isn't a match says why (score or confidence too low).",
      "More matches with a local model: its quotes are now checked as leniently as in Assess, and you choose the minimum score and AI confidence (default 75 and 50%) in Settings → Job feed.",
      "The job feed pauses while your own assessments wait for the AI, and a clear message tells you when Ollama is stopped.",
    ],
  },
  {
    version: "1.7.1", date: "2026-11-30", title: "Assess is never greyed out without a reason",
    summary: "Assess now saves your job changes first, and tells you when the job still needs criteria.",
    items: [
      "With unsaved changes (for example criteria you just added), Assess saves the job and then starts.",
      "A job without criteria (a new job, or one where you uploaded requirements but didn't add them yet) now says so and takes you to the Criteria section, instead of a greyed-out button.",
    ],
  },
  {
    version: "1.7.0", date: "2026-11-29", title: "Improve your CV for a job",
    summary: "A new Improve page per CV and job: a keyword check, CV tips and interview preparation. And things meant for screening other people are gone.",
    items: [
      "Improve (on a job's CV list): see which of the job's key terms your CV uses, plus basic checks like length, sections and results in numbers. Instant, no AI.",
      "CV tips: concrete rewording in the job's own terms, only from what your CV already says. Things the job asks that your CV doesn't show are marked \"Add, only if true\".",
      "Interview preparation: likely questions, why they'd ask them, what from your CV to bring up, and questions you can ask them.",
      "With a local model these run in the background, like assessments; you can leave the page.",
      "Removed, because this is for your own CV: automatic deletion of old CVs, the decision/sign-off leftovers and the CSV export per job. Export everything and delete all stay in Settings.",
    ],
  },
  {
    version: "1.6.0", date: "2026-11-29", title: "Jobs from fantastic.jobs",
    summary: "The job feed now uses fantastic.jobs (jobs from 200,000+ company career pages) next to Arbeitnow and Remotive; Adzuna and Jooble are gone.",
    items: [
      "fantastic.jobs: add your API key in Settings → Job feed. One search covers all your search words and countries, optionally with LinkedIn and other job boards too.",
      "Each job fantastic.jobs returns costs a credit: set the most jobs per search, and later searches only ask for jobs added since the last one.",
      "More countries to pick, including Portugal, Ireland and the Nordic countries.",
      "Adzuna and Jooble are removed, together with their saved keys.",
    ],
  },
  {
    version: "1.5.0", date: "2026-11-29", title: "Pick the countries you want jobs in",
    summary: "The job feed searches the countries you choose (up to 6) and drops postings from elsewhere.",
    items: [
      "Settings → Job feed: \"Countries that interest you\" is a dropdown where you tick several countries. Adzuna and Jooble search each of them.",
      "Arbeitnow and Remotive can't search by country: their postings are kept when the location fits one of your countries, and remote or worldwide jobs always fit.",
    ],
  },
  {
    version: "1.4.0", date: "2026-11-29", title: "Use a CV in more than one job",
    summary: "Add a CV you already uploaded to another job from a dropdown, without uploading it again.",
    items: [
      "On a job's CV list: \"Or add a CV from another job\". Search by name or job, pick it and add it.",
      "Each job gets its own copy, so deleting it from one job keeps it in the other. The original upload date is kept, so automatic deletion still counts from the first upload.",
    ],
  },
  {
    version: "1.3.2", date: "2026-11-29", title: "Set the rating yourself",
    summary: "Fix the AI's rating for any requirement with one tap, and local models' answers are no longer thrown away over small format slips.",
    items: [
      "Each requirement has \"Your rating\" (0–4): when the AI missed something that's in the CV, set it yourself and the score is worked out again. It's marked \"set by you\".",
      "Local models' answers that bend the format (confidence as 85 instead of 0.85, a rating as text) are now used instead of being dropped as \"skipped\".",
      "When a local model paraphrases instead of quoting, the CV sentence it refers to is used as evidence (marked as a close match), instead of setting the rating to 0.",
    ],
  },
  {
    version: "1.3.1", date: "2026-11-29", title: "Says which model it uses",
    summary: "The Job feed and Jobs pages describe the AI you chose: a local Ollama model or Claude.",
    items: [
      "Job feed: names the model that scores postings, and says nothing leaves your network when it's a local Ollama model.",
      "Jobs: the \"AI isn't set up\" note no longer asks for an Anthropic key when Ollama is set up.",
    ],
  },
  {
    version: "1.3.0", date: "2026-11-29", title: "Local models find more in the CV",
    summary: "Local models check one requirement at a time and near-exact quotes count; a check of how a CV meets your requirements, without hiring decisions.",
    items: [
      "With Ollama, each requirement is checked on its own question, which small models handle much better. The CV comes first, so the model reuses its reading of it.",
      "A quote that's nearly word for word in the CV now counts: the real CV passage is shown, marked \"close match\". Before, the rating was set to 0.",
      "More models to download (qwen3:8b, qwen2.5:7b, qwen3:4b, gemma3:4b), or type any name from ollama.com/library.",
      "No more decision step: the assessment shows the match score and how many requirements (and must-haves) the CV clearly meets.",
    ],
  },
  {
    version: "1.2.3", date: "2026-11-29", title: "Local assessments you can walk away from",
    summary: "Leave the page while the local model works: when you come back the CV shows it's still being assessed, and the result opens when it's done.",
    items: [
      "Back on the job page while a local assessment runs: its button shows the running time again and the result opens when it's ready.",
      "While the local model is busy, the other Assess buttons wait, with a note saying which CV it's working on.",
    ],
  },
  {
    version: "1.2.2", date: "2026-11-29", title: "Long local assessments finish",
    summary: "Assessments with Ollama that take more than 5 minutes no longer fail with \"could not be reached\".",
    items: [
      "The local model's answer is now streamed as it's written. Before, the connection gave up when no answer had started after 5 minutes, which a CPU easily needs for one CV.",
    ],
  },
  {
    version: "1.2.1", date: "2026-11-29", title: "Upload the requirements, and Ollama on the CPU",
    summary: "Upload a job description file to fill the posting and turn its bullet points into criteria; local models now run on the CPU by default.",
    items: [
      "Job: Upload requirements (PDF, Word or .txt). The text fills the posting and its requirement bullets are offered as criteria (nice-to-haves with a low weight), no AI needed.",
      "Ollama: models run on the CPU unless you turn on \"Use the graphics card\". Older built-in graphics (like Intel HD 4600) made the model fail to load.",
      "When Ollama fails, the message now says why (its own error), not just \"returned an error\".",
    ],
  },
  {
    version: "1.2.0", date: "2026-11-29", title: "Use a local AI model with Ollama",
    summary: "Assess CVs with a model running on your own Umbrel (Ollama), so nothing leaves your network.",
    items: [
      "Settings → AI provider: choose Claude (cloud) or Ollama (on your Umbrel). Connect to Ollama, download a suggested model and pick it.",
      "With a local model, assessments run in the background and the page waits for them: on a home server's CPU one CV can take a few minutes.",
      "The job feed uses the same provider, so it can also run fully local.",
    ],
  },
  {
    version: "1.1.1", date: "2026-11-29", title: "See every job posting",
    summary: "The Job feed has an All postings view with each CV's score.",
    items: [
      "All postings: every posting fetched in the last 14 days, with each CV's score and confidence, or why it wasn't scored.",
      "Matches still only shows postings with a score and a confidence of 75 or more.",
    ],
  },
  {
    version: "1.1.0", date: "2026-11-29", title: "A job feed for your CVs",
    summary: "CV Matcher looks for new jobs on job sites and shows the ones that fit each CV with a score and a confidence of 75 or more.",
    items: [
      "Job feed: new postings from Adzuna, Jooble, Arbeitnow and Remotive, scored against every CV you uploaded.",
      "Only strong fits show up: a score of 75 or more and 75% confidence or more, listed per CV (a job can show up under several CVs).",
      "Tap Why to see each requirement from the posting and the quotes from the CV behind the score.",
      "Pick the job sites, search words, location and a daily limit on AI calls in Settings, and let it look once a day.",
    ],
  },
  {
    version: "1.0.0", date: "2026-11-28", title: "First version on your Umbrel",
    summary: "Score CVs against the criteria from a job posting, with quotes from the CV as evidence and a person signing off every decision.",
    items: [
      "Jobs with weighted criteria; the AI can suggest criteria from the job posting.",
      "Upload CVs as PDF, Word .docx or plain text. Each criterion is rated 0–4 with quotes copied from the CV, and quotes that aren't in the CV are ignored.",
      "A score from 0 to 100 calculated by the app, a confidence level, and warnings when a CV seems to contain instructions aimed at the AI.",
      "A required human sign-off: you choose the decision and final score, and your name is recorded.",
      "The same look as MyFinances and StreamScout: icon rail, jobs sidebar, light and dark mode.",
      "Old CVs are deleted after the number of days you choose; export everything or delete everything from Settings.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "cvmatcher-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
