/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.24.0", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Without MyKeys, you add keys here as before.",
    ],
  },
  {
    version: "1.23.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "Home opens with the job your CVs fit best, with its score and the requirements met.",
      "The menu is at the top, and on a phone at the bottom. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "1.22.2", date: "2026-12-27", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
      "Install CV Matcher on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "1.21.1", date: "2026-12-10", title: "Job feed at night",
    summary: "New jobs are looked for and scored once a night, so the AI is free during the day.",
    items: [
      "The job feed looks for new jobs once a night, between 00:00 and 06:00, instead of a little every hour. What isn't scored by 06:00 is scored the next night.",
      "The night follows your time zone, which you can change in Settings → Job feed.",
      "With the new AI Queue app installed, CV Matcher takes turns with your other apps for Ollama, and they can see when it is ahead of them.",
    ],
  },
  {
    version: "1.20.1", date: "2026-12-09", title: "APIs",
    summary: "Your Anthropic and fantastic.jobs keys under Settings → APIs.",
    items: [
      "Settings → APIs: the Anthropic and fantastic.jobs keys in one list, the same as in the other apps. An Anthropic key is still tried before it is saved.",
      "Adding a key no longer switches the AI provider: choose Claude or Ollama under AI provider. Keys you saved before keep working.",
    ],
  },
  {
    version: "1.19.0", date: "2026-12-09", title: "Notifications with ntfy only",
    summary: "Phone notifications now go through the ntfy app only.",
    items: [
      "Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before.",
    ],
  },
  {
    version: "1.18.1", date: "2026-12-09", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "What's new is shorter: one entry per version, with only the changes you'll notice.",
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
      "Jobs you add yourself can have a link to the posting (https), with an Open posting button on their card.",
      "A posting you add to your selected jobs leaves the job feed (both All postings and the matches).",
      "Each job has an Application box: tick “I applied” (the date is kept), and archive it with how it ended: got the job, not successful, I withdrew, didn't apply or position closed.",
      "New Archive tab with your archived jobs, last first; open one and press Bring back to put it on Home again.",
      "Notifications: get a message on your phone (ntfy or Home Assistant) when the job feed finds a match for one of your CVs. Set it up in Settings → Notifications.",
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
    version: "1.15.3", date: "2026-12-02", title: "AI countdown",
    summary: "Every AI wait shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
      "Assessments, CV tips and interview preparation keep updating through short connection drops instead of stopping.",
      "View CV works on phones: the PDF is drawn page by page in the app, instead of relying on the browser's PDF viewer (phone browsers showed a broken-file icon).",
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
      "Stop an assessment, CV tips or interview preparation; Stop all for a job.",
      "Job feed ordered by best match, with a location filter.",
      "Home: your CVs, selected jobs and top 10 matches on one screen.",
      "View CV: PDF CVs show as the PDF itself; Word and text CVs can be printed or saved as PDF.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "1.12.1", date: "2026-11-30", title: "Open the app through your own address",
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
    ],
  },
  {
    version: "1.9.0", date: "2026-11-30", title: "Overview of your CVs and best matches",
    summary: "CVs come first, with an overview of every CV and your 10 best matches. Read a CV in a pop-up, and Jobs is now called Other opportunities.",
    items: [
      "Overview: a card per CV with its best match, and your top 10 matches over the job feed and your other opportunities: score ring, requirements met, partly met and missing, AI confidence.",
      "View CV: read a CV's text in a pop-up, from the overview, the CV list or an opportunity.",
      "New menu order: CVs, Job feed, Other opportunities (the jobs you found yourself).",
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
    ],
  },
  {
    version: "1.7.1", date: "2026-11-30", title: "Improve your CV for a job",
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
    ],
  },
  {
    version: "1.4.0", date: "2026-11-29", title: "Use a CV in more than one job",
    summary: "Add a CV you already uploaded to another job from a dropdown, without uploading it again.",
    items: [
      "On a job's CV list: \"Or add a CV from another job\". Search by name or job, pick it and add it.",
    ],
  },
  {
    version: "1.3.2", date: "2026-11-29", title: "Local models find more in the CV",
    summary: "Local models check one requirement at a time and near-exact quotes count; a check of how a CV meets your requirements, without hiring decisions.",
    items: [
      "A quote that's nearly word for word in the CV now counts: the real CV passage is shown, marked \"close match\". Before, the rating was set to 0.",
      "No more decision step: the assessment shows the match score and how many requirements (and must-haves) the CV clearly meets.",
      "Each requirement has \"Your rating\" (0–4): when the AI missed something that's in the CV, set it yourself and the score is worked out again. It's marked \"set by you\".",
    ],
  },
  {
    version: "1.2.3", date: "2026-11-29", title: "Use a local AI model with Ollama",
    summary: "Assess CVs with a model running on your own Umbrel (Ollama), so nothing leaves your network.",
    items: [
      "Settings → AI provider: choose Claude (cloud) or Ollama (on your Umbrel). Connect to Ollama, download a suggested model and pick it.",
      "The job feed uses the same provider, so it can also run fully local.",
      "Job: Upload requirements (PDF, Word or .txt). The text fills the posting and its requirement bullets are offered as criteria (nice-to-haves with a low weight), no AI needed.",
    ],
  },
  {
    version: "1.1.1", date: "2026-11-29", title: "A job feed for your CVs",
    summary: "CV Matcher looks for new jobs on job sites and shows the ones that fit each CV with a score and a confidence of 75 or more.",
    items: [
      "Job feed: new postings from Adzuna, Jooble, Arbeitnow and Remotive, scored against every CV you uploaded.",
      "Only strong fits show up: a score of 75 or more and 75% confidence or more, listed per CV (a job can show up under several CVs).",
      "Tap Why to see each requirement from the posting and the quotes from the CV behind the score.",
      "Pick the job sites, search words, location and a daily limit on AI calls in Settings, and let it look once a day.",
      "All postings: every posting fetched in the last 14 days, with each CV's score and confidence, or why it wasn't scored.",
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
