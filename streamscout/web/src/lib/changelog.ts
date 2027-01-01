/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes for What's new, newest first. Add an entry at the top for every version (and in CHANGELOG.md).
 *  title = one line about what people can do now; summary = one sentence; items = 3–5 short points. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "2.19.0", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Settings → APIs can check whether your RapidAPI key works for this app's service.",
      "Without MyKeys, you add keys here as before.",
    ],
  },
  {
    version: "2.18.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "The start screen opens with one of today's picks as a large cover.",
      "The menu is at the top, and on a phone at the bottom. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "2.17.2", date: "2026-12-27", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
      "Install StreamScout on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "2.16.1", date: "2026-12-09", title: "APIs",
    summary: "Your data sources and keys under Settings → APIs.",
    items: [
      "Settings → APIs: TMDB, MDBList, OMDb and Streaming Availability in one list, the same as in the other apps. Add an API picks from the services StreamScout can use; each key is saved or removed on its own.",
    ],
  },
  {
    version: "2.15.0", date: "2026-12-09", title: "Notifications with ntfy only",
    summary: "Phone notifications now go through the ntfy app only.",
    items: [
      "Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before.",
    ],
  },
  {
    version: "2.14.1", date: "2026-12-09", title: "Sign in with Pocket ID",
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
    version: "2.13.5", date: "2026-12-03", title: "Tell me when it streams",
    summary: "A notification when a title starts streaming anywhere, and English audio and subtitles as icons.",
    items: [
      "Tell me when it streams: on a movie that isn't on any streaming service yet, or a series' next season, press the bell. Every 6 hours StreamScout checks every country, and the first time it streams anywhere you get a notification on your phone.",
      "Settings → Titles you follow lists them, and Settings → Notifications sets where messages go (the ntfy app or Home Assistant), the same as in MyParcels and CV Matcher.",
      "New English filter next to “You're in”: any, English audio or subtitles, English audio, or English subtitles.",
      "Where to watch: countries with exactly the same services (and the same English audio and subtitles) share one row, listed under each other.",
      "Every subscription gets its picks on Home, also one that isn't offered where you are (like RTP Play from the Netherlands): they come from a country where it streams, preferring one your VPN reaches, marked “VPN needed” with that country's flag.",
      "Where to watch now also lists services that TMDB records for a whole series rather than per season (like RTP Play in Portugal), for every season that has aired. Before, such a series showed on Home but not under Where to watch.",
      "A season that streams where you are now also lists your subscriptions that only have it in another country (like RTP Play in Portugal, from the Netherlands), marked “VPN needed”. Before, Home could pick a title on RTP Play that Where to watch then didn't show.",
    ],
  },
  {
    version: "2.12.0", date: "2026-12-03", title: "People, admins and Seen",
    summary: "Everyone gets their own account and lists; mark new seasons as seen.",
    items: [
      "Each person has their own account: their own services, tastes, watched list and watch list, seen only by them.",
      "New people can ask for an account on the sign-in page. An admin approves or turns down the request in Settings → People.",
      "Admins and regular users. The first account is the admin. Admins manage people and the keys for TMDB, ratings and audio, which are the same for everyone.",
      "Lost both your password and your recovery codes? Reset it as the Umbrel's owner, by making a folder in the app's data folder with Umbrel's Files app.",
      "New seasons & sequels is split into Series and Movies. Mark a series as Seen to hide it until a later episode or season; movies have Watched and Watch list buttons.",
    ],
  },
  {
    version: "2.11.1", date: "2026-12-02", title: "Cinema: watched and watch list",
    summary: "Mark cinema films as watched or save them for later.",
    items: [
      "New in cinemas: each film has Watched and Watch list buttons. Films you mark as watched leave the cinema list.",
    ],
  },
  {
    version: "2.10.0", date: "2026-12-02", title: "Watch list tab",
    summary: "Your watch list gets its own tab, and every title shows which list it is on.",
    items: [
      "New Watch list tab, right after Search: everything you saved for later, with Watched (moves it to your Watched list) and Remove on each title.",
      "Every movie and series shows whether it's already on a list: a green tick when watched, a blue bookmark when on your watch list. Press it again to take it off.",
      "New in cinemas shows Rotten Tomatoes and IMDb scores (with your OMDb or MDBList key) next to TMDB's.",
    ],
  },
  {
    version: "2.9.0", date: "2026-12-01", title: "Watch list, watched list and new seasons",
    summary: "Save titles to a watch list, see everything you watched, and get told about new seasons and sequels.",
    items: [
      "Home: “You're in” to switch country, your watch list, new seasons & sequels of what you watched, and “New picks” per service.",
      "Watched list: every movie and series you marked as watched; Watched and Watch list buttons on Home and in Search.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
    ],
  },
  {
    version: "2.8.1", date: "2026-11-30", title: "Open the app through your own address",
    summary: "Settings → Public address: enter the address you publish the app at (for example a Cloudflare tunnel) and opening the app from Umbrel takes you there.",
    items: [
      "Settings → Public address: enter your https address, e.g. https://app.yourdomain.com.",
      "With the option on, opening the app from Umbrel or another local link goes to that address.",
      "If the tunnel is ever down, add ?local to the local address to stay on your network.",
    ],
  },
  {
    version: "2.7.1", date: "2026-11-30", title: "New in cinemas, on Home",
    summary: "The top of Home shows the movies that came out in cinemas in your country in the last six weeks.",
    items: [
      "New in cinemas: posters of recent cinema releases in your home country, newest first, with the local release date and TMDB rating.",
    ],
  },
  {
    version: "2.6.0", date: "2026-11-29", title: "In cinemas near you?",
    summary: "Movies show whether they're in cinemas in your home country, or when they're coming.",
    items: [
      "A movie released in cinemas in your home country in the last 90 days shows \"In cinemas\" with the release date; one coming in the next 6 months shows \"Coming to cinemas\".",
    ],
  },
  {
    version: "2.5.1", date: "2026-11-29", title: "Rotten Tomatoes scores for far more titles",
    summary: "Add a free MDBList key to see Rotten Tomatoes critics and audience scores, also for series; seasons your home country lacks list the countries your VPN reaches.",
    items: [
      "MDBList (free key in Settings) gives the Rotten Tomatoes Tomatometer and audience score for many more titles than OMDb, series too. With both keys, MDBList comes first.",
      "Seasons your home country doesn't stream list the countries your VPN can take you to again, even when other seasons stream at home.",
      "Pick your VPN in a dropdown above the results; the table shows the countries it reaches. Choose All countries to see the rest, marked \"not on\" your VPN. No more VPN column.",
    ],
  },
  {
    version: "2.4.1", date: "2026-11-29", title: "Something to watch, every day",
    summary: "A new Home page suggests a movie and a series on each of your subscriptions, and results show scores and English audio and subtitles.",
    items: [
      "Home: a movie and a series per subscription, streaming in your home country, new every day and based on the genres you like.",
      "Mark a suggestion as watched, not for you, or ask for more like it. Change your tastes or undo marks in Settings.",
      "Rotten Tomatoes and IMDb scores (add a free OMDb key in Settings); tap the score to open Rotten Tomatoes.",
      "English audio and subtitles per service and country (add a free Streaming Availability key in Settings).",
      "A Rotten Tomatoes button on every title: with the score when OMDb has it, otherwise it opens the search on Rotten Tomatoes.",
    ],
  },
  {
    version: "2.3.0", date: "2026-11-28", title: "The same app frame as MyFinances",
    summary: "StreamScout now uses the exact same building blocks as MyFinances and CV Matcher: the same rail, sidebar, cards and dropdowns.",
    items: [
      "A sidebar with your setup: home country, VPN and subscriptions, one tap from Settings.",
    ],
  },
  {
    version: "2.2.0", date: "2026-11-28", title: "A calmer look, light or dark",
    summary: "StreamScout now looks and works like MyFinances, in light, dark or following your device.",
    items: [
      "Appearance in the rail (or the top bar on a phone): Light, Dark or System.",
    ],
  },
  {
    version: "2.1.0", date: "2026-11-28", title: "Pick your VPN from 31 providers",
    summary: "See which countries your own VPN covers, and filter results with dropdowns.",
    items: [
      "Choose NordVPN, ExpressVPN, Surfshark, Proton VPN, Mullvad and 26 more, or enter your own country list.",
      "Filter results by VPN, country and streaming service, right above the table.",
    ],
  },
  {
    version: "2.0.0", date: "2026-11-01", title: "First version",
    summary: "Per-season streaming availability, home country first.",
    items: [
      "Search any series or movie and see every season's services, country by country.",
      "Your own account with recovery codes; your TMDB key is stored encrypted.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "streamscout-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
