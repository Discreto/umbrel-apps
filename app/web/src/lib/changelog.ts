/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown under "What's new". Newest first.
 *  title = the short way (one line), summary = one sentence for the quick look, items = the long way.
 *  Add an entry at the top whenever you bump the version in umbrel-app.yml. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.11.1", date: "2027-01-02", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Without MyKeys, you add keys here as before.",
      "On your phone's home screen, the app is now called MyFinances and its icon fills the circle like the other apps.",
    ],
  },
  {
    version: "1.10.0", date: "2026-12-28", title: "Investments",
    summary: "List your investments and see what they're worth and what they earned.",
    items: [
      "Overview has a list of the funds, shares and crypto you own: how many, the price, and the gain if you enter what you paid.",
      "Update prices changes them all in one go. The account's balance and your net worth follow.",
    ],
  },
  {
    version: "1.9.0", date: "2026-12-28", title: "Tags",
    summary: "Label transactions across categories and see what each label cost.",
    items: [
      "Open a transaction to give it one or more tags, such as Holiday 2027. Search or filter first and Tag all does them all at once.",
      "Overview shows what each tag cost in the period. Tags on the Transactions page renames, recolours and deletes them.",
    ],
  },
  {
    version: "1.8.0", date: "2026-12-28", title: "Cash flow",
    summary: "See who paid you and where the money went.",
    items: [
      "Month and Overview show your income flowing into each category and what was left over. The thicker the band, the more money.",
      "If you spent more than came in, the difference shows as coming from savings. Tap a name to see its payments.",
    ],
  },
  {
    version: "1.7.0", date: "2026-12-28", title: "Net worth over time",
    summary: "See how your net worth changed, month by month.",
    items: [
      "Home → Overview has a line with your net worth at the end of each month: bank accounts, savings, investments and your home, less the mortgage.",
      "Balances you enter are now kept with their date. Earlier values lets you add older ones, such as last year's investments.",
    ],
  },
  {
    version: "1.6.0", date: "2026-12-28", title: "Savings goals",
    summary: "Set what you want to save and by when, and see what it takes per month.",
    items: [
      "Home → Overview shows each goal with what is saved and what it takes per month to be there in time.",
      "A goal can follow the balance of a savings account, or an amount you enter yourself.",
      "When the account's bank files are in the app, it also says when you'll get there at the pace of the last months.",
    ],
  },
  {
    version: "1.5.0", date: "2026-12-28", title: "Budgets per category",
    summary: "Set what you want to spend per category each month, and see what is left.",
    items: [
      "Month shows each budget with what is left, and turns red when you go over. Tap one to see its payments.",
      "Set budgets shows what you usually spend, and can fill that in for you.",
    ],
  },
  {
    version: "1.4.0", date: "2026-12-28", title: "Subscriptions, like Wallos",
    summary: "A budget, a calendar, statistics and phone reminders for your subscriptions.",
    items: [
      "Subscriptions has three views: the list with search, filters and sorting, a calendar of each month's payments, and statistics per month, category, payment method and who pays.",
      "Set a monthly budget and see what is left of it. Worth a look points out price rises, overlapping services and cancelled subscriptions that are still charged.",
      "Tap a subscription to see its last payments and how its price changed. Duplicate it, open its website, or mark it as cancelled and see what you save.",
      "Prices in other currencies count in euros at the European Central Bank's daily rate.",
      "Reminders on your phone through ntfy, also to cancel a free trial in time, and a private address to see your payments in Google Calendar: Settings → General.",
    ],
  },
  {
    version: "1.3.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "Month opens with what you spent as a large cover, with your income and what is left over.",
      "The menu is at the top, and on a phone at the bottom. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "1.2.2", date: "2026-12-27", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
      "Install MyFinances on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "1.1.1", date: "2026-12-09", title: "APIs",
    summary: "The Taxes Anthropic key also under Settings → APIs.",
    items: [
      "Settings → APIs: the Anthropic key that Taxes uses to read statements, in the same list as in the other apps. It is the same key as in Taxes → Settings.",
    ],
  },
  {
    version: "1.0.0", date: "2026-12-09", title: "Version 1.0",
    summary: "A shorter What's new, and version 1.0.",
    items: [
      "What's new is shorter: one entry per version, with only the changes you'll notice.",
      "Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).",
    ],
  },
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
    version: "0.21.1", date: "2026-12-03", title: "People and admins",
    summary: "Others can ask for an account; each person has their own finances.",
    items: [
      "Sign-in page: “Request an account”. The request waits until an admin approves it in Settings → People (switch requests on there first).",
      "Each person has their own finances, kept in a separate database: nobody sees anyone else's accounts, transactions, holidays, mortgage or taxes. Your existing finances stay yours.",
      "Admins and regular users: the first account is the admin. Admins approve or turn down requests, add people, make someone an admin, turn an account off, set a new password or remove someone (with their finances). The public address is for admins only.",
      "Lost your password and your recovery codes? The Umbrel's owner can still reset it with a folder in Files, now for any account by its username.",
      "Settings → Security: admins see everyone's activity, with who did what.",
      "The first payment rate now shows in the month by month table: the first month has that rate and its interest, and the months after use the loan's rate.",
    ],
  },
  {
    version: "0.20.1", date: "2026-12-02", title: "Remove loans, tidier forms",
    summary: "Each loan has its own line and can be deleted.",
    items: [
      "Mortgage: each loan part has Edit and Delete buttons on its card (Delete asks once more). Before, they were hidden under “Add extra repayment…”.",
      "The side panel lists each loan on its own line under Loans; tap one to open it on the Mortgage page.",
    ],
  },
  {
    version: "0.19.0", date: "2026-12-02", title: "AI countdown",
    summary: "Reading a tax document with Claude shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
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
    ],
  },
  {
    version: "0.16.0", date: "2026-12-01", title: "Holidays across countries, cash expenses, and Portuguese",
    summary: "Holidays show every country they went through, take cash and earlier payments (like flights), and the app speaks Portuguese.",
    items: [
      "Holidays: the badge fans out the flags of every country a holiday spent money in.",
      "Add expense on a holiday: link a bank payment outside its dates (the flights) or add cash spending.",
      "Suggested holidays: remove one with ×. Spending abroad: hide a country (e.g. online shops based there) and show it again.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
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
    ],
  },
  {
    version: "0.13.0", date: "2026-11-30", title: "Sign in with a username, like your other apps",
    summary: "MyFinances now signs in with a username and password, the same as StreamScout, CV Matcher and MyParcels.",
    items: [
      "Your next sign-in asks you to choose a username once; your password stays the same.",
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
    version: "0.11.1", date: "2026-11-30", title: "Your month at a glance, and transfers counted once",
    summary: "A new Month tab shows what you spent, how it compares with the month before and where it went; money between your own accounts no longer counts as spending.",
    items: [
      "Month: pick any month to see what you spent, the change since the month before, income, what's left over, the biggest costs per category and the biggest payments.",
      "Transfers: the money arriving on your other account may now be up to 5 days later and still be recognised. Add your name as banks write it (Settings) so transfers to accounts you don't upload count too.",
      "\"Between your own accounts?\": the Month tab lists payments that look like transfers between your accounts; one tap confirms or dismisses them.",
    ],
  },
  {
    version: "0.10.0", date: "2026-11-29", title: "Your subscriptions, matched to their payments",
    summary: "Add a subscription yourself; when its payments show up in your bank data, you're asked whether they're the same, or you link them by hand.",
    items: [
      "Subscriptions you add yourself are matched to repeating bank payments by name or service: \"Are these payments your HBO Max subscription?\" Yes links them, No doesn't ask again.",
      "In the subscription's own screen: link it to payments by hand, or unlink it.",
    ],
  },
  {
    version: "0.9.2", date: "2026-11-29", title: "Renegotiate your rate, and try what-ifs",
    summary: "Add a renegotiated mortgage rate from any month, try higher or lower extra repayments to see when you'd be mortgage-free, and set your yearly penalty-free limit.",
    items: [
      "Renegotiated rate: add the new rate from any date, with its new fixed period. It counts from that month on; the months before keep the old rate. The loan part shows how much interest it saves.",
      "What if…: try one-off or yearly extra repayments (more or less than you planned), a new rate, or lowering the payment instead of shortening the term. You see when you'd be mortgage-free, the interest and everything still to pay, next to your plan. Nothing is saved.",
      "Penalty-free limit: set how much you may repay extra per calendar year (10% of what you borrowed by default) in Settings. The Mortgage page shows what's left this year and warns when you go over it; the what-ifs can stay within it.",
      "With several loan parts, the what-ifs put extra repayments on the highest rate first, or on the part you choose.",
      "The \"Who pays which year\" table is no longer on the Subscriptions page: tick Shared when adding or editing a subscription and set who pays each year right there.",
      "Open a transaction to another IBAN and tap \"It's my account\": every payment to and from that account becomes a transfer, so it no longer counts as spending or income.",
      "Mortgage: an Extra repayment button at the top of the page, with the penalty-free amount left for that year.",
      "What if…: try a fixed extra repayment every month, too.",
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
    ],
  },
  {
    version: "0.6.0", date: "2026-11-28", title: "Your own password",
    summary: "The app now has its own login, so your finances stay protected even when Umbrel's login is off.",
    items: [
      "On first launch you create a password and get ten recovery codes. There's no email reset, so keep the codes somewhere safe; each one works once.",
      "Settings, Security: change your password, make new recovery codes, see and sign out other devices, and read the activity log of sign-ins and other security events.",
      "Removing example data asks for your password again. You're signed out after 12 hours without activity, and after 30 days in any case.",
    ],
  },
  {
    version: "0.5.0", date: "2026-11-27", title: "Your taxes, inside MyFinances",
    summary: "A new Taxes section brings Dutch Tax Helper into the app: check your income tax for 2021–2026 and correct earlier years.",
    items: [
      "Taxes in the rail (and the tab bar on a phone) opens Dutch Tax Helper, with Overview, Return, Documents, Guide and Settings.",
      "See per year whether you paid too much, the right amount or too little, with the box 1, 2 and 3 estimate next to your assessment.",
      "Step-by-step guides with Belastingdienst links, including how to correct an earlier year before its deadline.",
      "Optional: add your own Anthropic API key under Taxes → Settings to read figures from documents. Without a key, nothing leaves your Umbrel.",
    ],
  },
  {
    version: "0.4.1", date: "2026-11-27", title: "A new look and feel",
    summary: "A fresh new look: an icon rail, an accounts sidebar with your net worth, and a privacy button that hides amounts.",
    items: [
      "A narrow icon rail on the left, with Home, Transactions, Upload, Holidays, Subscriptions and Mortgage.",
      "Next to it, your accounts: net worth on top, then cash, savings, investments, your home and your mortgage, filtered by All, Assets or Debts. Hide or show it with the panel button.",
      "The eye button blurs every amount, handy when someone looks over your shoulder.",
      "On a phone: a tab bar at the bottom and your accounts behind the panel button at the top.",
      "No sample data anymore: a new app opens on the setup wizard, ready for your own bank files.",
      "Show me an example (in the wizard, and under Settings, Your data, while the app is empty) loads three years of made-up transactions, holidays, a mortgage, shared subscriptions and accounts.",
    ],
  },
  {
    version: "0.3.1", date: "2026-11-27", title: "At home on umbrelOS",
    summary: "A new look built with shadcn/ui, a glass sidebar, light and dark mode that follow your device, and a setup wizard.",
    items: [
      "On a computer, navigation moved to a floating glass sidebar like umbrelOS's own. Phones keep the glass header and the tab bar at the bottom.",
      "Light and dark mode follow your device. The sun/moon button lets you pick Light, Dark or System.",
      "On first launch a three-step wizard asks for your household name and home country, then your first bank file. Nothing to set up over SSH.",
      "A new What's new button, in the sidebar on a computer and in the header on a phone. A dot on it means there's a release you haven't looked at yet.",
    ],
  },
  {
    version: "0.2.0", date: "2026-11-20", title: "Rebuilt in TypeScript",
    summary: "Same app, rebuilt on a sturdier base: money in whole cents, CAMT.053 import and a full export of your data.",
    items: [
      "Import CAMT.053 bank files (XML) from ING, Rabobank and ABN AMRO next to CSV. For any other CSV you can pick which column is which.",
      "Uploading the same file twice adds nothing, while two identical coffees on the same day are both kept.",
      "Rules run on every import and can be re-applied to everything with one button.",
      "Export everything as JSON, or each table as CSV, from Settings.",
    ],
  },
  {
    version: "0.1.3", date: "2026-11-17", title: "First version on your Umbrel",
    summary: "Upload bank exports, see spending by category and by country, and keep track of your mortgage.",
    items: [
      "Upload exports from ING, Rabobank, ABN AMRO, Revolut and other banks.",
      "Spending is put into categories automatically, and you teach it with rules.",
      "Spending per country and per holiday, with trips suggested from card payments abroad.",
      "A mortgage screen with what's left to repay and the interest still to come.",
      "Installs from your own Umbrel Community App Store; your data stays on your Umbrel.",
      "A flag for each country and an icon for each category.",
      "Pick any year you have data for, or compare years side by side.",
      "Utilities are split into energy, heating, water, internet and TV, and mobile phone.",
      "The Mortgage tab replicates your Excel schedule: interest per month rounded to the cent, extra repayments, rate changes and tax relief, checked against what the bank took.",
      "Money moving between your own accounts (ING to Revolut, say) is matched and left out of income and expenses.",
      "A Subscriptions tab finds recurring payments, spots price increases and keeps a who-pays-which-year rotation for shared subscriptions.",
      "Four key numbers at the top of the overview, each compared with the period before: net worth, monthly cash flow, savings rate and total expenses.",
      "Spending by category as a ring chart next to a searchable list of recent transactions. Tap a category to filter the list.",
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
