# Changelog

## 2.19.0 (2027-01-01)

- Keys can come from the app MyKeys: `server/mykeys/` asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409). Without MyKeys nothing changes.
- Check the key (admins): one request shows whether the RapidAPI key works for this app's service.

## 2.18.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- The start screen opens with one of today's picks as a large cover.
- Web app only: no server, API or data change.

## 2.17.2 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 2.17.1 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 2.17.0 (2026-12-10)

- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 2.16.1 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 2.16.0 (2026-12-09)

- Settings → APIs: TMDB, MDBList, OMDb and Streaming Availability in one list, the same as in the other apps. Add an API picks from the services StreamScout can use; each key is saved or removed on its own.

## 2.15.0 (2026-12-09)

- Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before.

## 2.14.1 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.

## 2.14.0 (2026-12-09)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 2.13.5 (2026-12-03)

- A season that streams where you are now also lists your subscriptions that only have it in another country (like RTP Play in Portugal, from the Netherlands), marked “VPN needed”. Before, Home could pick a title on RTP Play that Where to watch then didn't show.

## 2.13.4 (2026-12-03)

- Where to watch now also lists services that TMDB records for a whole series rather than per season (like RTP Play in Portugal), for every season that has aired. Before, such a series showed on Home but not under Where to watch.

## 2.13.3 (2026-12-03)

- Every subscription gets its picks on Home, also one that isn't offered where you are (like RTP Play from the Netherlands): they come from a country where it streams, preferring one your VPN reaches, marked “VPN needed” with that country's flag.
- Series that have ended or were cancelled no longer show “Tell me when … streams”: no new season is coming.

## 2.13.2 (2026-12-03)

- Where to watch: countries with exactly the same services (and the same English audio and subtitles) share one row, listed under each other.
- A season that needs a VPN says so next to its name (“VPN needed”); the “Home · no VPN needed” label is gone.
- Every row has the same height, whether or not a service has English audio and subtitle icons.

## 2.13.1 (2026-12-03)

- New in cinemas: every film shows its four scores the same way, one per line in the same order (TMDB, Rotten Tomatoes critics, audience, IMDb), with the numbers lined up; a missing score shows “–” with a greyed icon.
- Clearer Rotten Tomatoes icons: a red tomato for fresh, a green splat for rotten and a striped popcorn bucket for the audience score.

## 2.13.0 (2026-12-03)

- Tell me when it streams: on a movie that isn't on any streaming service yet, or a series' next season, press the bell. Every 6 hours StreamScout checks every country, and the first time it streams anywhere you get a notification on your phone.
- Settings → Titles you follow lists them, and Settings → Notifications sets where messages go (the ntfy app or Home Assistant), the same as in MyParcels and CV Matcher.
- Where to watch: English audio and subtitles are now two small icons under each service (green when there, crossed out when not) instead of labels next to it.
- New English filter next to “You're in”: any, English audio or subtitles, English audio, or English subtitles.
- The filters sit two per row, so the countries and VPN names are no longer cut off.
- Scores: the Rotten Tomatoes audience score (popcorn) now shows “–” when there's none, like IMDb.

## 2.12.0 (2026-12-03)

- Each person has their own account: their own services, tastes, watched list and watch list, seen only by them.
- New people can ask for an account on the sign-in page. An admin approves or turns down the request in Settings → People.
- Admins and regular users. The first account is the admin. Admins manage people and the keys for TMDB, ratings and audio, which are the same for everyone.
- Lost both your password and your recovery codes? Reset it as the Umbrel's owner, by making a folder in the app's data folder with Umbrel's Files app.
- New seasons & sequels is split into Series and Movies. Mark a series as Seen to hide it until a later episode or season; movies have Watched and Watch list buttons.

## 2.11.1 (2026-12-02)

- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 2.11.0 (2026-12-02)

- New in cinemas: each film has Watched and Watch list buttons. Films you mark as watched leave the cinema list.
- Poster rows line up: a title on one line keeps the same space as a title on two, so the dates and ratings under them are level.
- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).

## 2.10.0 (2026-12-02)

- New Watch list tab, right after Search: everything you saved for later, with Watched (moves it to your Watched list) and Remove on each title.
- The Watched tab now shows only what you watched.
- Every movie and series shows whether it's already on a list: a green tick when watched, a blue bookmark when on your watch list. Press it again to take it off.
- New in cinemas shows Rotten Tomatoes and IMDb scores (with your OMDb or MDBList key) next to TMDB's.

## 2.9.0 (2026-12-01)

- Watch list (table, migration 3), watched list with posters, returning titles (TMDB tv next episode, movie collections), per-service regenerate.
- One ServiceLogo, RatingBadges with TMDB/RT/IMDb logos and “–”; MDBList RT paths accepted.
- Settings reorganised; kit: flags, i18n, collapsible panel, one scrollbar.

## 2.8.1 — 2026-11-30

- Public address: the save is wrapped in withReauth, so the server's "reauth" answer opens the password
  prompt instead of failing.

## 2.8.0 — 2026-11-30

- Public address setting (GET/PUT /api/settings/public-address, PUT needs a recent password): page
  navigations (GET/HEAD, Sec-Fetch-Mode navigate or Accept text/html, not /api or /health) through
  another host are redirected (302) to the owner's https origin with the same path. Never when the
  request came through Cloudflare (cf-ray, cf-connecting-ip, CDN-Loop), already on that host, or with
  ?local. Target only from the setting (no open redirect); "//" paths become "/".

## 2.7.1 — 2026-11-30

- Shared UI kit: rail labels centred with a tight line height (two-line labels).

## 2.7.0 — 2026-11-29

- Home: "New in cinemas" strip. GET /api/cinema: TMDB /discover/movie with region = home country,
  with_release_type 2|3 and release dates in the last 42 days (regional dates), popularity order,
  top 12, each with its local theatrical date from /movie/{id}/release_dates.

## 2.6.0 — 2026-11-29

- Movies: cinema status in the home country from TMDB /movie/{id}/release_dates (theatrical types
  2/3): "In cinemas" for a release in the last 90 days, "Coming to cinemas" within 180 days.

## 2.5.1 — 2026-11-29

- Re-release of 2.5.0. The store offered 2.5.0 while the compose file still pinned the 2.4.1 image,
  so installs that updated in that window kept the old code. Images are now tagged from
  package.json and the store version only changes together with the digest pin.

## 2.5.0 — 2026-11-29

- **MDBList** as a second, optional score source (free key, write-only and encrypted like the
  others; checked against MDBList before saving): Rotten Tomatoes Tomatometer and audience score
  and IMDb, also for series OMDb has no score for. MDBList comes before OMDb when both are set.
  New allowed upstream host: api.mdblist.com.
- Score pills with the IMDb logo, a tomato / splat for the Tomatometer and popcorn for the audience.
- Fix: seasons the home country doesn't stream list the VPN-reachable countries again (2.4 hid
  every other country as soon as one season streamed at home).
- The VPN column is gone: pick the VPN in the dropdown above the table and it shows the countries
  that VPN reaches; "All countries" adds the rest, marked "not on <VPN>".

## 2.4.1 — 2026-11-29

- Rotten Tomatoes button on every title (score when OMDb has it, else a search link); OMDb queried with tomatoes=true for tomatoMeter and the exact page URL.
- The poster is on the left of the title card again.

## 2.4.0 — 2026-11-29

- **Home with daily recommendations**: one movie and one series per subscription, available in your
  home country (TMDB discover), matching the genres you like or skip, a minimum rating and how
  recent. Asked on the first visit, editable in Settings. Picks rotate daily; titles shown in the last
  14 days make way for new ones. Watched / Not for me remove a title (and lower similar genres);
  More like this adds TMDB's similar titles to the mix. Stored in SQLite (migration 2).
- **Rotten Tomatoes and IMDb scores** from OMDb (optional free key), shown on results and Home; the
  score opens Rotten Tomatoes.
- **English audio and subtitles** per service and country from the Streaming Availability API
  (optional free RapidAPI key).
- When the home country streams any season, other countries aren't listed.
- The streaming-service dropdown is now an "Only my subscriptions" checkbox.
- Links to other streaming-search sites removed.

## 2.3.0 — 2026-11-28

- The UI is rebuilt on the shared UI kit of the umbrel-apps store (React, shadcn/ui, Tailwind CSS),
  so it is the same as MyFinances and CV Matcher: icon rail, a "Your setup" sidebar, breadcrumb bar,
  cards, native dropdowns for short lists and a searchable dropdown for long ones, the same sign-in
  screens and What's new.
- Preferences and Security are combined in Settings (gear button); #prefs and #security links still work.
- The server serves the built UI from web/dist (read once at start into a fixed map of routes).
- The test page is built from the same UI (npm run build:test-page).

## 2.2.0 — 2026-11-28

- **New look**, matching My Finances: icon rail and breadcrumb bar on a computer; top bar and
  tab bar on a phone; content in cards; Geist font; Lucide icons; a violet app icon.
- **Light, Dark or System**, from the Appearance button in the rail (or top bar on a phone) or
  in Preferences. Remembered on the device, applied before the page paints (no flash).
- **What's new**: a sparkles button with a dot until you've seen the latest release, a short
  pop-up and a full timeline screen. Notes live in `web/changelog.js`.
- Screens are now Search, Preferences and Security (hash routes, so back/forward work).
- Every screen has an empty state; saving shows a toast; "Delete all data" needs a second click
  as well as your password.
- Dates read "28 Nov 2026".
- No new dependencies: the design is ported to plain CSS/JS (see README).

## 2.1.0 — 2026-11-28

- **31 VPN providers** instead of NordVPN only: NordVPN, ExpressVPN, Surfshark, Proton VPN,
  CyberGhost, Private Internet Access, Mullvad, IPVanish, PureVPN, Windscribe, Hotspot Shield,
  hide.me, HMA, TunnelBear, PrivateVPN, VyprVPN, Ivacy, PrivadoVPN, Astrill, FastestVPN,
  TorGuard, IVPN, StrongVPN, AirVPN, Mozilla VPN, Norton VPN, McAfee VPN, Bitdefender VPN,
  Avast SecureLine, AVG Secure VPN, Kaspersky VPN. Also "Custom list" and "No VPN".
  Country lists are approximate and dated (see `server/vpns.js`).
- **Dropdowns everywhere:** home country (all 250 countries and territories), VPN, custom VPN
  countries and streaming services are searchable dropdowns.
- **Result filters** above the table: VPN (switching it saves your choice), Country (covered
  by your VPN / all / one country) and Streaming service (all / mine / one service).
- **Migration:** a 2.0 NordVPN list you edited becomes your custom list; the untouched default
  becomes "NordVPN". Nothing to do by hand.
- **Preview:** the test page has a "Try demo data" mode with made-up titles (no TMDB key
  needed). CI builds it on every change and attaches it to each release.
- API: report rows now carry `vpn` (was `nord`) and the report has `vpn: { id, name }`.

## 2.0.0

- First release.
