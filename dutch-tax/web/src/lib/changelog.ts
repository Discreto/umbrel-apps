/** Release notes shown under "What's new". Newest first.
 *  title = the short way (one line), summary = one sentence for the quick look, items = the long way.
 *  Add an entry at the top whenever you bump the version in umbrel-app.yml. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "3.0.0", date: "2026-11-27", title: "Same look and home as My Finances",
    summary: "Dutch Tax Helper now looks, works and installs like My Finances: same sidebar, privacy button and setup, from the same app store.",
    items: [
      "Next to the icon rail, a tax years sidebar shows what you paid too much in the years you can still correct, and every year with its outcome. Hide or show it with the panel button.",
      "The eye button blurs every amount, also in the input fields, handy when someone looks over your shoulder.",
      "The same calm greys, cards, black buttons (white in dark mode), Geist font and tabular figures as My Finances. Pick Light, Dark or System under the sun/moon button.",
      "The home screen opens with four key figures: paid too much, paid too little, box 3 savings with your actual return, and the next deadline.",
      "On first launch, a three-step setup asks your name and whether you have a tax partner, then your first documents.",
      "Messages after saving, uploading or exporting, and an export of everything you entered as one file.",
      "Installs from the same Alexandre app store as My Finances, and can be added to your phone's home screen.",
    ],
  },
  {
    version: "2.1.0", date: "2026-11-27", title: "One return, all three boxes together",
    summary: "Box 1, box 2 and box 3 are now on one Tax return screen, in collapsible parts that follow the order of the real return.",
    items: [
      "The separate Box 3 screen is gone: box 3 is now a part of the Tax return, next to work, home, business, deductions and box 2.",
      "Each part opens and closes. Closed, it shows a one-line summary and its amount, so you see the whole return at a glance. Expand all or collapse all with one click.",
      "The result card shows the tax per box; click a box to jump to that part.",
      "The checklist and notes for the year are at the bottom of the same screen. On the overview, the box 3 table per year now folds away.",
    ],
  },
  {
    version: "2.0.0", date: "2026-11-27", title: "Your whole income tax return",
    summary: "Estimate your whole return per year, with salary, home, business, deductions, box 2 and box 3, and compare it with your assessment.",
    items: [
      "A new Income tax screen covers wages and benefits, self-employed profit, your own home, gifts, medical costs, alimony, annuity premiums, box 2 and box 3.",
      "It applies the box 1 brackets, the general, labour and child tax credits, the eigenwoningforfait and Hillen deduction, the self-employed deduction and SME profit exemption, and the limit on deductions in the top bracket, for every year from 2021 to 2026.",
      "Enter the tax from your assessment to see whether you paid too much, the right amount or too little, and what you can expect to pay or get back.",
      "With a tax partner, each of you has your own figures; thresholds use your combined income and the child credit goes to the lower earner.",
      "Every rate links to the Belastingdienst page it comes from. Documents such as salary statements, mortgage statements and WOZ decisions can now fill in the income figures too.",
    ],
  },
  {
    version: "1.3.0", date: "2026-11-27", title: "A calmer look, matching Umbrel's finance apps",
    summary: "The app now looks like Sure, the personal finance app in the Umbrel App Store, with the selected year always in view.",
    items: [
      "Sure's colours, Geist font and soft cards, in light and dark mode. The fonts ship with the app, so nothing loads from the internet.",
      "A narrow icon rail replaces the sidebar, with Home, Year, Documents, Guide and Settings. On a phone they sit in a tab bar at the bottom.",
      "A breadcrumb bar at the top shows where you are, next to the year tabs.",
      "A panel on the right shows the selected tax year at a glance: outcome, amounts and the next step. Hide or show it with the panel button.",
    ],
  },
  {
    version: "1.2.0", date: "2026-11-27", title: "See what's new",
    summary: "A What's new button and screen show every release, short or in full.",
    items: [
      "A What's new button in the top bar shows the latest release in a few lines. A dot on it means there is a release you have not opened yet.",
      "The What's new screen lists every release, newest first, grouped by month. Each release shows a one-line title; open it for the full details, or switch to Detailed to open them all.",
      "The version you are running is shown at the bottom of the sidebar.",
    ],
  },
  {
    version: "1.1.0", date: "2026-11-27", title: "Try it in your browser",
    summary: "The app also runs as a preview without a server, keeping your figures in the browser.",
    items: [
      "When no server answers, the app runs entirely in the browser: figures, notes and checklists are kept in this browser and stay after a reload.",
      "A banner says you are in the preview. Storing documents, reading them with Claude and the API key setting work once the app is installed on your Umbrel.",
    ],
  },
  {
    version: "1.0.0", date: "2026-11-27", title: "Dutch Tax Helper on your Umbrel",
    summary: "The tax helper is now an umbrelOS app that saves everything on your own server.",
    items: [
      "Installs from a Community App Store and opens straight to the dashboard behind your Umbrel login. No setup files, no SSH.",
      "Figures, notes, checklists and documents are saved in the app's data folder on your Umbrel and are included in Umbrel backups.",
      "A Documents screen stores your statements and assessments per tax year. With your own Anthropic API key, added in Settings, Claude reads the figures; without a key nothing leaves your Umbrel.",
      "New look with a sidebar, light and dark mode that follows your system, and a year bar that stays at the top.",
    ],
  },
  {
    version: "0.5.0", date: "2026-11-27", title: "Paid too much, accurate or too little",
    summary: "Each year now says clearly whether you paid too much, the right amount or too little, and a step-by-step guide was added.",
    items: [
      "The outcome compares what you were charged with the lowest tax that applies: on the assumed return or on your actual return. Within €10 counts as accurate.",
      "Paying too little is flagged too, with the advice to correct it yourself before an additional assessment.",
      "A step-by-step guide covers filing a yearly return, reopening an earlier year and reporting your box 3 actual return, with a Belastingdienst link on every step.",
    ],
  },
  {
    version: "0.4.0", date: "2026-11-27", title: "Every figure checked against belastingdienst.nl",
    summary: "All rates now come from Belastingdienst pages with a link beside each, and the selected year is always visible.",
    items: [
      "Rates, allowances, debt thresholds and tax rates for 2021–2026 come from belastingdienst.nl. The 2021 debt threshold was corrected to €3,200.",
      "For 2021 and 2022 the old bracket method is calculated as well and the lower is used, as the Belastingdienst did. Amounts are rounded down to whole euros; the result matches their 2023 worked example.",
      "Example figures were removed; a Show me an example button shows how it looks without saving anything.",
      "The selected tax year is shown in the bar at the top, in the calculator and in the yearly table.",
    ],
  },
  {
    version: "0.3.0", date: "2026-11-27", title: "Upload statements, see refunds per year",
    summary: "Upload documents to fill in figures, and see the possible refund for every year at a glance.",
    items: [
      "Upload bank and investment statements, assessments, photos or CSV files; the figures found can be added to a tax year.",
      "A yearly table shows tax charged, tax on your actual return and the possible refund, with a total for the years you can still correct.",
      "Your actual return can be built from interest, dividends, value change, rent, costs and interest paid.",
    ],
  },
  {
    version: "0.2.0", date: "2026-11-27", title: "Box 3 calculator for every year",
    summary: "Estimate box 3 tax per year, compare with your actual return and track each year's documents.",
    items: [
      "Year cards for 2021–2026 show each year's correction deadline, with a warning when one is close.",
      "The calculator shows every step of the box 3 calculation and the possible saving with your actual return.",
      "A checklist, status and notes per year, and instructions for correcting an earlier year.",
    ],
  },
];

export const LATEST = RELEASES[0];
export const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const fmtDay = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const fmtMonth = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

const SEEN = "dutch-tax-helper-seen-version";
export const seenVersion = () => { try { return localStorage.getItem(SEEN) || ""; } catch { return ""; } };
export const markSeen = () => { try { localStorage.setItem(SEEN, LATEST.version); } catch { /* storage unavailable */ } };
export const hasUnseenRelease = () => seenVersion() !== LATEST.version;
export const markReleasesSeen = () => markSeen();
export const dateLabel = fmtDate;
