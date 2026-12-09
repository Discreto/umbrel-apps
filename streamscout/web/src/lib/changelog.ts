/** Release notes for What's new, newest first. Add an entry at the top for every version (and in CHANGELOG.md).
 *  title = one line about what people can do now; summary = one sentence; items = 3–5 short points. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "2.14.0", date: "2026-12-09", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "2.13.5", date: "2026-12-03", title: "Your subscriptions abroad, every season",
    summary: "Where to watch keeps your subscriptions from other countries, also when it streams at home.",
    items: [
      "A season that streams where you are now also lists your subscriptions that only have it in another country (like RTP Play in Portugal, from the Netherlands), marked “VPN needed”. Before, Home could pick a title on RTP Play that Where to watch then didn't show.",
    ],
  },
  {
    version: "2.13.4", date: "2026-12-03", title: "Series-wide services",
    summary: "Where to watch shows services TMDB lists for the whole series.",
    items: [
      "Where to watch now also lists services that TMDB records for a whole series rather than per season (like RTP Play in Portugal), for every season that has aired. Before, such a series showed on Home but not under Where to watch.",
    ],
  },
  {
    version: "2.13.3", date: "2026-12-03", title: "Every subscription has picks",
    summary: "Subscriptions from other countries get picks too, marked VPN needed.",
    items: [
      "Every subscription gets its picks on Home, also one that isn't offered where you are (like RTP Play from the Netherlands): they come from a country where it streams, preferring one your VPN reaches, marked “VPN needed” with that country's flag.",
      "Series that have ended or were cancelled no longer show “Tell me when … streams”: no new season is coming.",
    ],
  },
  {
    version: "2.13.2", date: "2026-12-03", title: "Countries grouped",
    summary: "Countries with the same services share a row.",
    items: [
      "Where to watch: countries with exactly the same services (and the same English audio and subtitles) share one row, listed under each other.",
      "A season that needs a VPN says so next to its name (“VPN needed”); the “Home · no VPN needed” label is gone.",
      "Every row has the same height, whether or not a service has English audio and subtitle icons.",
    ],
  },
  {
    version: "2.13.1", date: "2026-12-03", title: "Scores line up",
    summary: "Cinema cards show their scores in the same rows.",
    items: [
      "New in cinemas: every film shows its four scores the same way, one per line in the same order (TMDB, Rotten Tomatoes critics, audience, IMDb), with the numbers lined up; a missing score shows “–” with a greyed icon.",
      "Clearer Rotten Tomatoes icons: a red tomato for fresh, a green splat for rotten and a striped popcorn bucket for the audience score.",
    ],
  },
  {
    version: "2.13.0", date: "2026-12-03", title: "Tell me when it streams",
    summary: "A notification when a title starts streaming anywhere, and English audio and subtitles as icons.",
    items: [
      "Tell me when it streams: on a movie that isn't on any streaming service yet, or a series' next season, press the bell. Every 6 hours StreamScout checks every country, and the first time it streams anywhere you get a notification on your phone.",
      "Settings → Titles you follow lists them, and Settings → Notifications sets where messages go (the ntfy app or Home Assistant), the same as in MyParcels and CV Matcher.",
      "Where to watch: English audio and subtitles are now two small icons under each service (green when there, crossed out when not) instead of labels next to it.",
      "New English filter next to “You're in”: any, English audio or subtitles, English audio, or English subtitles.",
      "The filters sit two per row, so the countries and VPN names are no longer cut off.",
      "Scores: the Rotten Tomatoes audience score (popcorn) now shows “–” when there's none, like IMDb.",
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
    version: "2.11.1", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "2.11.0", date: "2026-12-02", title: "Cinema: watched and watch list",
    summary: "Mark cinema films as watched or save them for later.",
    items: [
      "New in cinemas: each film has Watched and Watch list buttons. Films you mark as watched leave the cinema list.",
      "Poster rows line up: a title on one line keeps the same space as a title on two, so the dates and ratings under them are level.",
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
    ],
  },
  {
    version: "2.10.0", date: "2026-12-02", title: "Watch list tab",
    summary: "Your watch list gets its own tab, and every title shows which list it is on.",
    items: [
      "New Watch list tab, right after Search: everything you saved for later, with Watched (moves it to your Watched list) and Remove on each title.",
      "The Watched tab now shows only what you watched.",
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
      "The same service logo everywhere, smaller so more fit; every score with its logo, “–” when there's none; Rotten Tomatoes opens the title's page.",
      "Settings: all data sources in one section, each folding open; where you are and your VPN are on Home and in Search.",
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "2.8.1", date: "2026-11-30", title: "Public address can be saved",
    summary: "Saving the Public address now asks for your password, as it should, instead of showing an error.",
    items: ["Settings → Public address: saving asks for your password and then saves."],
  },
  {
    version: "2.8.0", date: "2026-11-30", title: "Open the app through your own address",
    summary: "Settings → Public address: enter the address you publish the app at (for example a Cloudflare tunnel) and opening the app from Umbrel takes you there.",
    items: [
      "Settings → Public address: enter your https address, e.g. https://app.yourdomain.com.",
      "With the option on, opening the app from Umbrel or another local link goes to that address.",
      "If the tunnel is ever down, add ?local to the local address to stay on your network.",
    ],
  },
  {
    version: "2.7.1", date: "2026-11-30", title: "Tidier menu labels",
    summary: "Menu labels that need two lines are now centred under their icon.",
    items: ["Menu labels are centred, also when a label is long enough to take two lines."],
  },
  {
    version: "2.7.0", date: "2026-11-29", title: "New in cinemas, on Home",
    summary: "The top of Home shows the movies that came out in cinemas in your country in the last six weeks.",
    items: [
      "New in cinemas: posters of recent cinema releases in your home country, newest first, with the local release date and TMDB rating.",
      "Tap one to see where it will stream.",
    ],
  },
  {
    version: "2.6.0", date: "2026-11-29", title: "In cinemas near you?",
    summary: "Movies show whether they're in cinemas in your home country, or when they're coming.",
    items: [
      "A movie released in cinemas in your home country in the last 90 days shows \"In cinemas\" with the release date; one coming in the next 6 months shows \"Coming to cinemas\".",
      "Based on TMDB's release dates per country. It's not a showtimes list, so check your local cinema.",
    ],
  },
  {
    version: "2.5.1", date: "2026-11-29", title: "2.5 for everyone",
    summary: "Re-release of 2.5.0: installs that updated early got the previous version's code.",
    items: [
      "Everything from 2.5.0: MDBList Rotten Tomatoes scores, the IMDb logo, countries your VPN reaches for seasons not at home, and the VPN dropdown.",
    ],
  },
  {
    version: "2.5.0", date: "2026-11-29", title: "Rotten Tomatoes scores for far more titles",
    summary: "Add a free MDBList key to see Rotten Tomatoes critics and audience scores, also for series; seasons your home country lacks list the countries your VPN reaches.",
    items: [
      "MDBList (free key in Settings) gives the Rotten Tomatoes Tomatometer and audience score for many more titles than OMDb, series too. With both keys, MDBList comes first.",
      "Scores now carry the IMDb logo, a tomato (or green splat when rotten) and popcorn for the audience score.",
      "Seasons your home country doesn't stream list the countries your VPN can take you to again, even when other seasons stream at home.",
      "Pick your VPN in a dropdown above the results; the table shows the countries it reaches. Choose All countries to see the rest, marked \"not on\" your VPN. No more VPN column.",
    ],
  },
  {
    version: "2.4.1", date: "2026-11-29", title: "Rotten Tomatoes on every title",
    summary: "Every title has a Rotten Tomatoes button, and the poster is back on the left.",
    items: [
      "A Rotten Tomatoes button on every title: with the score when OMDb has it, otherwise it opens the search on Rotten Tomatoes.",
      "OMDb is asked for its extra Rotten Tomatoes fields, so more titles get a score and the exact page.",
      "The poster sits on the left of the title again.",
    ],
  },
  {
    version: "2.4.0", date: "2026-11-29", title: "Something to watch, every day",
    summary: "A new Home page suggests a movie and a series on each of your subscriptions, and results show scores and English audio and subtitles.",
    items: [
      "Home: a movie and a series per subscription, streaming in your home country, new every day and based on the genres you like.",
      "Mark a suggestion as watched, not for you, or ask for more like it. Change your tastes or undo marks in Settings.",
      "Rotten Tomatoes and IMDb scores (add a free OMDb key in Settings); tap the score to open Rotten Tomatoes.",
      "English audio and subtitles per service and country (add a free Streaming Availability key in Settings).",
      "When your home country streams a show, other countries aren't listed. One checkbox shows only your subscriptions.",
    ],
  },
  {
    version: "2.3.0", date: "2026-11-28", title: "The same app frame as MyFinances",
    summary: "StreamScout now uses the exact same building blocks as MyFinances and CV Matcher: the same rail, sidebar, cards and dropdowns.",
    items: [
      "A sidebar with your setup: home country, VPN and subscriptions, one tap from Settings.",
      "Preferences and Security are together in Settings, behind the gear, as in the other apps.",
      "Dropdowns, buttons, sign-in screens and What's new look exactly like MyFinances.",
      "Results, filters and where-to-watch work as before.",
    ],
  },
  {
    version: "2.2.0", date: "2026-11-28", title: "A calmer look, light or dark",
    summary: "StreamScout now looks and works like MyFinances, in light, dark or following your device.",
    items: [
      "Appearance in the rail (or the top bar on a phone): Light, Dark or System.",
      "Search, Preferences and Security sit in the rail on a computer and in a tab bar on a phone.",
      "What's new lives behind the sparkles button, with a dot until you've seen the latest release.",
      "Results sit in clean cards, with the filters right above the table.",
    ],
  },
  {
    version: "2.1.0", date: "2026-11-28", title: "Pick your VPN from 31 providers",
    summary: "See which countries your own VPN covers, and filter results with dropdowns.",
    items: [
      "Choose NordVPN, ExpressVPN, Surfshark, Proton VPN, Mullvad and 26 more, or enter your own country list.",
      "Home country, VPN and streaming services are searchable dropdowns.",
      "Filter results by VPN, country and streaming service, right above the table.",
      "Your old NordVPN list moves over by itself.",
    ],
  },
  {
    version: "2.0.0", date: "2026-11-01", title: "First version",
    summary: "Per-season streaming availability, home country first.",
    items: [
      "Search any series or movie and see every season's services, country by country.",
      "Your own account with recovery codes; your TMDB key is stored encrypted.",
      "Installs from your own Umbrel Community App Store.",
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
