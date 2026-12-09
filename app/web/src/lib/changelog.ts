/** Release notes shown under "What's new". Newest first.
 *  title = the short way (one line), summary = one sentence for the quick look, items = the long way.
 *  Add an entry at the top whenever you bump the version in umbrel-app.yml. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.22.0", date: "2026-12-09", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.21.1", date: "2026-12-03", title: "First payment rate in the table",
    summary: "The first month uses the rate from your bank statement.",
    items: [
      "The first payment rate now shows in the month by month table: the first month has that rate and its interest, and the months after use the loan's rate.",
      "Each loan part shows the loan's rate at the start and the first payment rate side by side, first in its details.",
    ],
  },
  {
    version: "0.21.0", date: "2026-12-02", title: "People and admins",
    summary: "Others can ask for an account; each person has their own finances.",
    items: [
      "Sign-in page: “Request an account”. The request waits until an admin approves it in Settings → People (switch requests on there first).",
      "Each person has their own finances, kept in a separate database: nobody sees anyone else's accounts, transactions, holidays, mortgage or taxes. Your existing finances stay yours.",
      "Admins and regular users: the first account is the admin. Admins approve or turn down requests, add people, make someone an admin, turn an account off, set a new password or remove someone (with their finances). The public address is for admins only.",
      "Someone an admin added or approved gets their own recovery codes at their first sign-in.",
      "Lost your password and your recovery codes? The Umbrel's owner can still reset it with a folder in Files, now for any account by its username.",
      "Settings → Security: admins see everyone's activity, with who did what.",
    ],
  },
  {
    version: "0.20.1", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.20.0", date: "2026-12-02", title: "Remove loans, tidier forms",
    summary: "Each loan has its own line and can be deleted.",
    items: [
      "Mortgage: each loan part has Edit and Delete buttons on its card (Delete asks once more). Before, they were hidden under “Add extra repayment…”.",
      "The side panel lists each loan on its own line under Loans; tap one to open it on the Mortgage page.",
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings: shorter field labels with the details as a hint underneath, and the account and category lists wide enough for their choices. On a phone, section buttons go under the title so titles don't wrap.",
    ],
  },
  {
    version: "0.19.0", date: "2026-12-02", title: "AI countdown",
    summary: "Reading a tax document with Claude shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
      "Taxes → Documents: “Reading with Claude…” now shows the time left, learnt from the documents read before in this browser.",
    ],
  },
  {
    version: "0.18.0", date: "2026-12-02", title: "A view per loan part",
    summary: "See each loan part on its own, or all of them together.",
    items: [
      "Mortgage: with more than one loan part, switch between all parts together and each part on its own. Each part gets its own summary, charts, loan part card and month-by-month table.",
      "Mortgage: with all parts together, “Balance over time” stacks each loan part in its own colour.",
    ],
  },
  {
    version: "0.17.0", date: "2026-12-02", title: "Mortgage summary, first payment rate",
    summary: "The mortgage summary shows everything at a glance.",
    items: [
      "Mortgage: the summary is always open and now holds the “Repaid so far” bar and the “Balance over time” and “Interest vs. repayment per year” charts.",
      "Mortgage: the first payment is set as a rate (as on your bank statement) instead of an amount.",
      "Amounts no longer break across two lines.",
    ],
  },
  {
    version: "0.16.0", date: "2026-12-01", title: "Holidays across countries, cash expenses, and Portuguese",
    summary: "Holidays show every country they went through, take cash and earlier payments (like flights), and the app speaks Portuguese.",
    items: [
      "Holidays: the badge fans out the flags of every country a holiday spent money in.",
      "Add expense on a holiday: link a bank payment outside its dates (the flights) or add cash spending.",
      "Suggested holidays: remove one with ×. Spending abroad: hide a country (e.g. online shops based there) and show it again.",
      "Settings: your names and accounts, one per line, up to 200.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "0.15.0", date: "2026-11-30", title: "Tidier holidays and mortgage",
    summary: "Leave single payments out of a holiday, set the first mortgage payment's interest right on the loan part, and fold the mortgage screen's sections.",
    items: [
      "Holidays: open a holiday's payments and leave out one that doesn't belong (e.g. a bill paid while away); put it back any time.",
      "Mortgage: the loan part shows the first payment's interest; tap the pencil to enter what your bank charged (often a partial month).",
      "Mortgage: every section folds open and shut, with Collapse all / Expand all. Your choice is remembered in this browser.",
    ],
  },
  {
    version: "0.14.0", date: "2026-11-30", title: "Get back in without your recovery codes",
    summary: "Lost your password and your recovery codes? Reset the password by creating a folder with Umbrel's Files app: only the server's owner can do that.",
    items: [
      "Sign-in → Forgot your password? → Lost your recovery codes too?",
      "MyFinances shows a folder name; create it in Files → Apps → umbrel-apps-myfinances → data, then choose a new password.",
      "Every device is signed out, you get 10 new recovery codes (the old ones stop working), and your finances stay as they are.",
    ],
  },
  {
    version: "0.13.0", date: "2026-11-30", title: "Sign in with a username, like your other apps",
    summary: "MyFinances now signs in with a username and password, the same as StreamScout, CV Matcher and MyParcels.",
    items: [
      "Your next sign-in asks you to choose a username once; your password stays the same.",
      "From then on, sign in with that username and your password. A password manager remembers both.",
      "Resetting the password with a recovery code also asks for the username.",
    ],
  },
  {
    version: "0.12.0", date: "2026-11-30", title: "Open the app through your own address",
    summary: "Settings → Public address: enter the address you publish the app at (for example a Cloudflare tunnel) and opening the app from Umbrel takes you there.",
    items: [
      "Settings → Public address: enter your https address, e.g. https://app.yourdomain.com.",
      "With the option on, opening the app from Umbrel or another local link goes to that address.",
      "If the tunnel is ever down, add ?local to the local address to stay on your network.",
    ],
  },
  {
    version: "0.11.1", date: "2026-11-30", title: "Tidier menu labels",
    summary: "Menu labels that need two lines are now centred under their icon.",
    items: ["Menu labels are centred, also when a label is long enough to take two lines."],
  },
  {
    version: "0.11.0", date: "2026-11-29", title: "Your month at a glance, and transfers counted once",
    summary: "A new Month tab shows what you spent, how it compares with the month before and where it went; money between your own accounts no longer counts as spending.",
    items: [
      "Month: pick any month to see what you spent, the change since the month before, income, what's left over, the biggest costs per category and the biggest payments.",
      "Transfers: the money arriving on your other account may now be up to 5 days later and still be recognised. Add your name as banks write it (Settings) so transfers to accounts you don't upload count too.",
      "\"Between your own accounts?\": the Month tab lists payments that look like transfers between your accounts; one tap confirms or dismisses them.",
      "On a transaction without an IBAN: \"It's me\" adds that name as yours.",
    ],
  },
  {
    version: "0.10.0", date: "2026-11-29", title: "Your subscriptions, matched to their payments",
    summary: "Add a subscription yourself; when its payments show up in your bank data, you're asked whether they're the same, or you link them by hand.",
    items: [
      "Subscriptions you add yourself are matched to repeating bank payments by name or service: \"Are these payments your HBO Max subscription?\" Yes links them, No doesn't ask again.",
      "Linked: the amounts and dates come from the payments, while your name, sharing, who pays and reminder stay.",
      "In the subscription's own screen: link it to payments by hand, or unlink it.",
    ],
  },
  {
    version: "0.9.2", date: "2026-11-29", title: "Transfers to your own accounts aren't spending",
    summary: "Mark a savings or joint account you don't upload as yours, and money to and from it counts as a transfer. Plus a clear Extra repayment button on the Mortgage page.",
    items: [
      "Open a transaction to another IBAN and tap \"It's my account\": every payment to and from that account becomes a transfer, so it no longer counts as spending or income.",
      "Mortgage: an Extra repayment button at the top of the page, with the penalty-free amount left for that year.",
      "What if…: try a fixed extra repayment every month, too.",
      "Who pays which year is set inside each shared subscription (from 0.9.1, which didn't reach every install).",
    ],
  },
  {
    version: "0.9.1", date: "2026-11-29", title: "Who pays, inside each subscription",
    summary: "The schedule, reminder and who pays which year now live in each subscription's own screen, opened when you add or edit it.",
    items: [
      "The \"Who pays which year\" table is no longer on the Subscriptions page: tick Shared when adding or editing a subscription and set who pays each year right there.",
      "Who pays is saved together with the rest of the subscription, also for a new one.",
    ],
  },
  {
    version: "0.9.0", date: "2026-11-29", title: "Renegotiate your rate, and try what-ifs",
    summary: "Add a renegotiated mortgage rate from any month, try higher or lower extra repayments to see when you'd be mortgage-free, and set your yearly penalty-free limit.",
    items: [
      "Renegotiated rate: add the new rate from any date, with its new fixed period. It counts from that month on; the months before keep the old rate. The loan part shows how much interest it saves.",
      "What if…: try one-off or yearly extra repayments (more or less than you planned), a new rate, or lowering the payment instead of shortening the term. You see when you'd be mortgage-free, the interest and everything still to pay, next to your plan. Nothing is saved.",
      "Penalty-free limit: set how much you may repay extra per calendar year (10% of what you borrowed by default) in Settings. The Mortgage page shows what's left this year and warns when you go over it; the what-ifs can stay within it.",
      "With several loan parts, the what-ifs put extra repayments on the highest rate first, or on the part you choose.",
    ],
  },
  {
    version: "0.8.0", date: "2026-11-29", title: "Never miss a subscription payment",
    summary: "Pick subscriptions from a list of common services, set any billing cycle, and get reminded before each payment.",
    items: [
      "Add a subscription by picking it from over 100 common services (Netflix, Spotify, iCloud+, Basic-Fit…), with its logo, or type your own.",
      "Billing cycles like every 2 months or every 4 weeks, counted from the first payment date you enter.",
      "Reminders: choose on the day, 1, 2, 3, 7 or 14 days before, and a banner shows on every screen when a payment is due.",
      "A Coming up list with the payments of the next 31 days.",
    ],
  },
  {
    version: "0.7.0", date: "2026-11-28", title: "Your bank files, used everywhere",
    summary: "Name accounts as you upload, see your mortgage payments next to the schedule, and take 1 January balances and mortgage interest straight into your tax return.",
    items: [
      "After an upload, name each account in the file (and say whether it's a current account, savings or investments). The name shows in the accounts list, net worth and the tax figures.",
      "Mortgage: before you add your loan, the page already shows the mortgage payments found in your bank files, with the lender's name filled in. Afterwards, See the payments opens them.",
      "Taxes, From your bank files: bank balances on 1 January for box 3 and the mortgage interest paid per year, each with Use in return to fill it in.",
      "Also there: money received per payer, so you can check you have an annual statement (jaaropgaaf) for every employer. Salaries in your bank are net, so the gross wage still comes from that statement.",
    ],
  },
  {
    version: "0.6.0", date: "2026-11-28", title: "Your own password",
    summary: "The app now has its own login, so your finances stay protected even when Umbrel's login is off.",
    items: [
      "On first launch you create a password and get ten recovery codes. There's no email reset, so keep the codes somewhere safe; each one works once.",
      "Settings, Security: change your password, make new recovery codes, see and sign out other devices, and read the activity log of sign-ins and other security events.",
      "Removing example data asks for your password again. You're signed out after 12 hours without activity, and after 30 days in any case.",
      "Wrong passwords pause sign-in for a while, your Anthropic API key (Taxes) is stored encrypted, and uploads and logo downloads are checked more strictly.",
    ],
  },
  {
    version: "0.5.0", date: "2026-11-27", title: "Your taxes, inside MyFinances",
    summary: "A new Taxes section brings Dutch Tax Helper into the app: check your income tax for 2021–2026 and correct earlier years.",
    items: [
      "Taxes in the rail (and the tab bar on a phone) opens Dutch Tax Helper, with Overview, Return, Documents, Guide and Settings.",
      "See per year whether you paid too much, the right amount or too little, with the box 1, 2 and 3 estimate next to your assessment.",
      "Step-by-step guides with Belastingdienst links, including how to correct an earlier year before its deadline.",
      "Same look, dark mode and privacy button as the rest of the app. Your tax figures and documents are kept in the same database on your Umbrel, and Remove example data never touches them.",
      "Optional: add your own Anthropic API key under Taxes → Settings to read figures from documents. Without a key, nothing leaves your Umbrel.",
    ],
  },
  {
    version: "0.4.1", date: "2026-11-27", title: "Start clean, or see an example",
    summary: "The app starts empty. A Show me an example button fills it with made-up data, and one click removes it again.",
    items: [
      "No sample data anymore: a new app opens on the setup wizard, ready for your own bank files.",
      "Show me an example (in the wizard, and under Settings, Your data, while the app is empty) loads three years of made-up transactions, holidays, a mortgage, shared subscriptions and accounts.",
      "While the example is loaded a banner says so on every page. Remove example data deletes all of it and brings back the default categories and rules; your household name and home country stay.",
      "The example can't be loaded on top of your own data, and nothing in it is real: invented shops, names and a made-up mortgage.",
    ],
  },
  {
    version: "0.4.0", date: "2026-11-27", title: "A new look and feel",
    summary: "A fresh new look: an icon rail, an accounts sidebar with your net worth, and a privacy button that hides amounts.",
    items: [
      "A narrow icon rail on the left, with Home, Transactions, Upload, Holidays, Subscriptions and Mortgage.",
      "Next to it, your accounts: net worth on top, then cash, savings, investments, your home and your mortgage, filtered by All, Assets or Debts. Hide or show it with the panel button.",
      "The eye button blurs every amount, handy when someone looks over your shoulder.",
      "Calm greys, white cards with a soft edge, black buttons (white in dark mode) and the Geist font.",
      "Transactions are grouped per day with the day's total, and categories show as coloured pills.",
      "On a phone: a tab bar at the bottom and your accounts behind the panel button at the top.",
    ],
  },
  {
    version: "0.3.1", date: "2026-11-27", title: "See what's new",
    summary: "A What's new button shows the latest release at a glance, with every earlier one a tap away.",
    items: [
      "A new What's new button, in the sidebar on a computer and in the header on a phone. A dot on it means there's a release you haven't looked at yet.",
      "Tapping it gives the short version: the latest release in a sentence and its main changes.",
      "See all updates opens the full history, newest first and grouped by month. Tap a release to read the details.",
    ],
  },
  {
    version: "0.3.0", date: "2026-11-27", title: "At home on umbrelOS",
    summary: "A new look built with shadcn/ui, a glass sidebar, light and dark mode that follow your device, and a setup wizard.",
    items: [
      "The whole app now uses shadcn/ui with Tailwind CSS, Radix UI, Lucide icons and the Inter font, in neutral greys with one emerald accent.",
      "On a computer, navigation moved to a floating glass sidebar like umbrelOS's own. Phones keep the glass header and the tab bar at the bottom.",
      "Light and dark mode follow your device. The sun/moon button lets you pick Light, Dark or System.",
      "Adding or editing a holiday, a subscription or a loan part opens in a dialog instead of a card on the page.",
      "On first launch a three-step wizard asks for your household name and home country, then your first bank file. Nothing to set up over SSH.",
      "New screenshots and a square icon for the App Store.",
    ],
  },
  {
    version: "0.2.0", date: "2026-11-20", title: "Rebuilt in TypeScript",
    summary: "Same app, rebuilt on a sturdier base: money in whole cents, CAMT.053 import and a full export of your data.",
    items: [
      "Rewritten in TypeScript: a Node server with a SQLite database that updates itself on start, and a React app you can install on your phone's home screen.",
      "Every amount is stored and calculated in whole cents, so totals never drift by a fraction.",
      "Import CAMT.053 bank files (XML) from ING, Rabobank and ABN AMRO next to CSV. For any other CSV you can pick which column is which.",
      "Uploading the same file twice adds nothing, while two identical coffees on the same day are both kept.",
      "Rules run on every import and can be re-applied to everything with one button.",
      "Export everything as JSON, or each table as CSV, from Settings.",
      "Runs on both Raspberry Pi (arm64) and regular PCs (amd64) and keeps the Umbrel login.",
    ],
  },
  {
    version: "0.1.3", date: "2026-11-17", title: "A clearer overview",
    summary: "Net worth, monthly cash flow, savings rate and expenses at the top, with a category chart next to your transactions.",
    items: [
      "Four key numbers at the top of the overview, each compared with the period before: net worth, monthly cash flow, savings rate and total expenses.",
      "Spending by category as a ring chart next to a searchable list of recent transactions. Tap a category to filter the list.",
      "Amounts line up in columns, with income in green and expenses in the normal text colour.",
    ],
  },
  {
    version: "0.1.2", date: "2026-11-15", title: "Your mortgage, like your Excel",
    summary: "The mortgage screen follows your spreadsheet month by month, transfers between your own accounts no longer count twice, and there's a Subscriptions tab.",
    items: [
      "The Mortgage tab replicates your Excel schedule: interest per month rounded to the cent, extra repayments, rate changes and tax relief, checked against what the bank took.",
      "Money moving between your own accounts (ING to Revolut, say) is matched and left out of income and expenses.",
      "A Subscriptions tab finds recurring payments, spots price increases and keeps a who-pays-which-year rotation for shared subscriptions.",
      "Shop logos next to transactions where a website is known.",
    ],
  },
  {
    version: "0.1.1", date: "2026-11-14", title: "Flags, icons and comparing years",
    summary: "Flags for every country, icons for every category, any year to pick and compare, and utilities split into their parts.",
    items: [
      "A flag for each country and an icon for each category.",
      "Pick any year you have data for, or compare years side by side.",
      "Utilities are split into energy, heating, water, internet and TV, and mobile phone.",
      "Lunch at the VodafoneZiggo office canteen counts as food, not as a utility bill.",
    ],
  },
  {
    version: "0.1.0", date: "2026-11-14", title: "First version on your Umbrel",
    summary: "Upload bank exports, see spending by category and by country, and keep track of your mortgage.",
    items: [
      "Upload exports from ING, Rabobank, ABN AMRO, Revolut and other banks.",
      "Spending is put into categories automatically, and you teach it with rules.",
      "Spending per country and per holiday, with trips suggested from card payments abroad.",
      "A mortgage screen with what's left to repay and the interest still to come.",
      "Installs from your own Umbrel Community App Store; your data stays on your Umbrel.",
    ],
  },
];

export const LATEST = RELEASES[0];
const SEEN_KEY = "finances-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
