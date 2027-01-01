/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "2.5.2", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Settings → APIs can check whether your RapidAPI key works for this app's service.",
      "Without MyKeys, you add keys here as before.",
      "A trip's photo, flag and map now show the place where you stay longest, not a stop of a few days on the way.",
      "E-mail import finds the total price in more e-mails (such as KILROY's) and no longer adds a hotel or car from an advert in a flight e-mail.",
    ],
  },
  {
    version: "2.4.0", date: "2027-01-01", title: "Trips without internet",
    summary: "Keep your planned trips on your phone and read them without a connection.",
    items: [
      "Settings → General → Without internet keeps your planned trips on this device: times, addresses, seats, booking references and notes. They update by themselves when you open the app with a connection.",
      "Without a connection, open MyTrips and choose Open saved trips. They open without signing in; signing out removes them from the device.",
    ],
  },
  {
    version: "2.3.0", date: "2026-12-27", title: "Map styles and trip photos",
    summary: "Choose how your maps look, and see a photo of where each trip goes.",
    items: [
      "Settings → General → Maps and photos has six map styles: quiet, standard, humanitarian, cycling, topographic and satellite. Your choice applies to every map.",
      "Each trip opens with a photo of its city, or of its country, from Wikimedia Commons. You can turn this off in the same place.",
      "In Trip settings, pick another photo, search another place, upload your own or use a map instead.",
    ],
  },
  {
    version: "2.2.2", date: "2026-12-27", title: "A new look",
    summary: "MyTrips is rebuilt around your next trip, with cover photos and a map.",
    items: [
      "The start screen opens with your next trip as a large cover, then your figures, your other trips and what comes next.",
      "Each trip has four parts: Plan, with the days next to a map of your flights, Transport, Bookings and Costs.",
      "Give a trip a cover photo in Trip settings. Without one, the cover is a map of where you land.",
      "The menu is at the top, and on a phone at the bottom with a + to add a booking. Language, light or dark, Settings and Sign out are under your initial.",
      "The flag and map of a trip now show where you stay, not where you change planes.",
    ],
  },
  {
    version: "2.1.1", date: "2026-12-27", title: "Trip expenses",
    summary: "What each trip cost, with the price of your bookings read from their e-mails.",
    items: [
      "Expenses: add what you spend on a trip, or on one flight or booking in it, in any currency. Each trip shows its total per currency.",
      "Forward a booking e-mail and its total price is added to the trip. Prices in the e-mails MyTrips already kept are added too.",
      "When an e-mail isn't clear about the price, the amount waits for you to confirm it.",
      "Install MyTrips on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "2.0.0", date: "2026-12-18", title: "MyFlights is now MyTrips",
    summary: "Hotels, car rentals, trains and more, grouped with your flights into trips.",
    items: [
      "Trips: everything you booked for a trip on one screen, day by day. Bookings close in time and place become one trip by themselves, and the flights you already had are grouped into trips too. Rename a trip or move a booking to another one.",
      "New kinds of booking: hotel, car rental, train, bus, ferry, restaurant and activity, with times in their own time zone, the address, the confirmation code and your notes.",
      "A reminder the day before each check-in, car pick-up and return, train, bus or ferry, table and activity, through the same notifications as your flights.",
      "Forward a hotel, car or train confirmation and the local AI on your Umbrel adds it for you. Your calendar address and Google Calendar show your bookings too.",
    ],
  },
  {
    version: "1.9.3", date: "2026-12-18", title: "Source e-mails",
    summary: "The e-mail a flight came from, kept on your Umbrel.",
    items: [
      "Source e-mail: a flight added from an e-mail shows that e-mail's text, its attachments (PDFs open as PDFs) and the original to download.",
      "Forward an e-mail again to link it to flights that are already in MyTrips.",
      "A flight from an e-mail gets notifications once it's confirmed.",
    ],
  },
  {
    version: "1.8.0", date: "2026-12-13", title: "Edit and confirm flights",
    summary: "Correct a flight's number, date, airports or times, and confirm flights AeroDataBox doesn't know.",
    items: [
      "Edit a flight: correct its number, date, airports, times or airline (for example an old booking added on the wrong year).",
      "An edited flight is looked up again on its new date and keeps being checked for changes.",
      "Flights from your e-mail that AeroDataBox can't confirm are still added, marked “Confirm details”: check them and edit if needed.",
    ],
  },
  {
    version: "1.6.1", date: "2026-12-13", title: "Statistics",
    summary: "All your flights in figures, on a map and in charts.",
    items: [
      "Statistics: a new screen with all your flights, past and upcoming, for one year or all of them: flights, distance, time flying, airports, countries and airlines.",
      "Every route on one map, flights per month or year, and the airports, routes, airlines, aircraft and countries you fly most.",
      "Punctuality from real times (on time, average and worst delay, cancelled and diverted) and records such as your longest flight and earliest departure.",
      "Import from e-mail reads calendar files, Apple Wallet passes, Word files and attached e-mails too, and a past flight AeroDataBox no longer knows is added as the e-mail tells it (marked in its note).",
    ],
  },
  {
    version: "1.5.4", date: "2026-12-12", title: "Flights from your e-mail",
    summary: "Forward a booking confirmation and its flights are added for you.",
    items: [
      "Import from e-mail: forward a booking confirmation to the address in Settings → General → Import from e-mail and MyTrips adds its flights, checks them at AeroDataBox and sends you a notification. Google Calendar follows as usual.",
      "Only e-mails from the addresses you list there are accepted, and each person's flights go to their own account. When the usual rules can't tell the flights apart, the local AI on your Umbrel reads the e-mail; nothing leaves your Umbrel.",
      "Past flights count too: forward old bookings to build up the history of your trips.",
    ],
  },
  {
    version: "1.4.0", date: "2026-12-12", title: "Google Calendar sync",
    summary: "Your flights straight into a Google calendar you choose, updated within a minute.",
    items: [
      "Google Calendar sync: sign in with Google once in Settings → General → Google Calendar and pick a calendar, also one shared with you. Your flights go straight into it and change there within a minute of changing here: delays, gates, cancellations, new and deleted flights. Seat, booking reference and notes stay in the app.",
      "An admin sets MyTrips up with Google once; the steps are on the same screen. The calendar address (now called Calendar address) stays for other calendar apps.",
    ],
  },
  {
    version: "1.3.2", date: "2026-12-12", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings → General → Calendar always shows your calendar address, with Copy, so you can add it again or give it to someone who shares your calendar. An address made with 1.3.0 or 1.3.1 couldn't be shown: make a new one once (Make a new address), then subscribe with it.",
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
    ],
  },
  {
    version: "1.2.0", date: "2026-12-10", title: "Google Calendar",
    summary: "Your flights in Google Calendar.",
    items: [
      "Your flights in Google Calendar: Settings → Calendar makes a private calendar address that Google Calendar (or Apple Calendar, Outlook) subscribes to. Times, terminals, gates, delays and cancellations follow your flights; seat, booking reference and notes stay in the app.",
      "Each flight has an Add to Google Calendar button, which opens Google's new-event page with the flight filled in.",
    ],
  },
  {
    version: "1.1.1", date: "2026-12-09", title: "APIs",
    summary: "The AeroDataBox key under Settings → APIs.",
    items: [
      "Settings → APIs: the AeroDataBox (RapidAPI) key in one list, the same as in the other apps. Your saved key keeps working.",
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
    version: "0.4.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.3.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own flights and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
    ],
  },
  {
    version: "0.2.2", date: "2026-12-02", title: "A real map",
    summary: "Your route on OpenStreetMap.",
    items: [
      "The route is drawn on a real map (OpenStreetMap), with the estimated position while in the air. Your Umbrel fetches and keeps the map pieces, so your browser only talks to MyTrips.",
    ],
  },
  {
    version: "0.1.0", date: "2026-12-01", title: "Your flights, with delays and gate changes",
    summary: "Add your flights and get told about delays, cancellations and gate changes on your phone.",
    items: [
      "Add a flight by its number and date (AeroDataBox, with your free RapidAPI key), from a booking PDF or e-mail text, or by hand.",
      "Upcoming and past flights with times at each airport, terminal, gate, check-in desks and baggage belt.",
      "Checked automatically, more often as departure nears; every change is kept in the flight's timeline.",
      "Notifications with ntfy: delays, cancellations, diversions, gate changes and a reminder the day before.",
      "The route on a map, with the estimated position while in the air.",
      "Português (Portugal) or English (UK); your own sign-in, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "myflights-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
