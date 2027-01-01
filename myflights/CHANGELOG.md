# Changelog

## 2.5.2 (2027-01-01)

- E-mail cost: a "Total" row with "Taxes (included in price)" on the line under it (KILROY's invoice table) was read as a total of taxes and skipped. A subtotal, or a total *of* taxes, discounts, miles… is now only ruled out on the same line, so KILROY's €4,430 is found. Kept e-mails that gave no cost are read once more on the next start (migration 14), so costs from e-mails already forwarded are added without forwarding them again.
- E-mail bookings: a hotel or car the local AI lists is kept only when the e-mail has a word of a real stay or rental (check-in/out, nights, room; pick-up, drop-off…) within 400 characters of its name or reference. KILROY's "book a hotel with us" and Avis adverts were added as a hotel.

## 2.5.1 (2027-01-01)

- A trip's place (its default name, flag, photo and map) is the city with the longest stay between flights. Before, the first stop longer than a day won, so two days in Los Angeles on the way to New Zealand gave that trip a Hollywood photo and a US flag. Automatic photos are looked up again when the place changes; chosen and uploaded ones stay.

## 2.5.0 (2027-01-01)

- Keys can come from the app MyKeys: `server/src/mykeys/` asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409). Without MyKeys nothing changes.
- Check the key (admins): one request shows whether the RapidAPI key works for this app's service.

## 2.4.0 (2027-01-01)

- Planned trips without internet, per device and off until chosen: Settings → General → Without internet. Saved: times, addresses, seats, booking references and notes; not costs, e-mails, covers or maps. They renew at start, after changes, when the connection is back and when the app is opened again.
- "Open saved trips" on the sign-in and "Can't reach" pages and when the connection goes. The copies open without signing in; signing out, or someone else signing in, removes them.
- A service worker keeps the app's own files (never `/api/` answers). Needs the https address. No server, API or data change; no new dependency.

## 2.3.0 (2026-12-27)

- Map styles, chosen per person in Settings → General → Maps and photos and used by every map: quiet (the default), standard, humanitarian (OSM France), cycling (CyclOSM), topographic (OpenTopoMap) and satellite (EOX Sentinel-2 cloudless, non-commercial). `GET /api/map-tiles/:style/:z/:x/:y`, `GET|PUT /api/settings/maps`.
- A trip without a cover gets a photo of its city, else its country, from Wikipedia / Wikimedia Commons, looked up by the Umbrel with the place name only and shown with its author and licence. On by default, per person.
- Trip settings: choose from photos of the place or of any place typed, upload one, use a map, or go back to the automatic photo. `GET /api/trips/:id/cover/photos`, `POST /api/trips/:id/cover`; `DELETE` now goes back to automatic. Migration 13; covers already uploaded stay.
- New outside connections: en.wikipedia.org, commons.wikimedia.org, thumb.wikimedia.org, upload.wikimedia.org, and the chosen map style's server. No new dependency.

## 2.2.2 (2026-12-27)

- The frame, covers, figures and side widgets of MyTrips moved to the shared UI kit, so every app has the same look. No visible change, no server or API change.

## 2.2.1 (2026-12-27)

- A trip's place (its default name, flag and map cover) is where the person stays, not the first airport: a change of planes on the way no longer counts. The first stop away from home longer than a day wins, else the longest one.

## 2.2.0 (2026-12-27)

- New look, inspired by the travel planner TREK (own code; none of TREK's code, pictures or logo is used): a bar at the top instead of the icon rail, a floating bar with + on phones, rounder cards, pill buttons and calm maps.
- Start screen: the next trip as a large cover with its dates, days to go and bookings; countries, trips, days away and distance flown; planned and past trips as cover cards; upcoming bookings, time zones and the next trip's costs at the side.
- Trip screen in four parts: Plan (the days in a panel you can hide, over a map you can drag and zoom), Transport, Bookings and Costs (total and per category). Name, cover photo and Delete are in Trip settings.
- Cover photos: `PUT|GET|DELETE /api/trips/:id/cover` (migration 12, files in `data/covers`). JPEG, PNG or WebP by their bytes, 3 MB; the browser shrinks the photo and drops its GPS position first. Without one the cover is a map of the destination.
- `GET /api/trips` and `/api/trips/:id` also give each trip's `cover` and `legs` (airports of its flights with known coordinates).
- No new outside connection and no new dependency.

## 2.1.1 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 2.1.0 (2026-12-22)

- Expenses: what a trip cost, on the trip as a whole or on one flight or booking in it (`/api/expenses`, migration 11). Amount in any currency (kept as a whole number of its smallest unit), category, date, description and note. Totals are per currency; nothing is converted, so no exchange-rate service is called. The trips list, the trip, flight and booking screens show them.
- Costs from booking e-mails: the "total" in the e-mail or its attachments (English, Portuguese, Dutch, German, French, Spanish) becomes one expense for the whole reservation, linked to its flights and bookings, and the notification says it. Fixed rules only; the local AI isn't asked for amounts. Marked for confirming when the e-mail names different totals, only says "$", or covers several kinds of booking. An amount already in the trip isn't added again.
- E-mails kept since 1.9.0 are read once for their cost on the first start.
- An expense moves with its flight or booking, stays in the trip when that is deleted, and goes with the trip. A trip whose bookings are all deleted stays while it has expenses.
- Export includes expenses; Delete everything removes them.

## 2.0.0 (2026-12-18)

MyFlights is now **MyTrips** (the Umbrel app id, image name and data folder stay `myflights`, so this installs as an update and keeps everything).

- Trips: each flight and booking belongs to a trip, shown day by day on its own screen (Trips is the new first screen, with Planned and Past). New flights and bookings join a trip by date and place: things within 2 days of each other go together, a trip away from home (the city you fly from and to most) lasts until a flight lands back home, up to 30 days between bookings, and a flight leaving home again starts a new trip. The flights that are already there are grouped on the first start (migration 10 adds the tables; trips/group.ts places them). Rename a trip, move a flight or booking to another trip or a new one, delete a trip with everything in it.
- Bookings that aren't flights: hotel, car rental, train, bus, ferry, restaurant, activity and other, with a start and optional end, each in its own IANA time zone, place, address, city and country, confirmation code, details, provider and notes (`/api/bookings`).
- Reminders: the day before each booking's start (and a car's return), with the "reminder the day before" setting, once each.
- Calendar address and Google Calendar: bookings are events too (hotels and car rentals as free time); confirmation codes, details and notes stay out, as for flights.
- E-mail import: the local AI also lists hotels, car rentals, trains, buses, ferries, restaurants and activities. Each is kept only when the e-mail names it (its name or code), checked as plain text, and marked "Confirm details" when its date isn't written in the e-mail or its time or time zone had to be guessed.
- Export includes trips and bookings; Delete everything removes them.
- New icon (a suitcase), name and texts in English and Portuguese.

## 1.9.3 (2026-12-18)

- A departure or arrival time that moved is green when it's earlier than planned and red when it's later (it was amber either way).

## 1.9.2 (2026-12-18)

- The flight page's notifications button is green when notifications are on and grey when they're off, so it's clear at a glance.

## 1.9.1 (2026-12-18)

- Notifications for flights from e-mails: a flight AeroDataBox couldn't confirm is added with notifications off (its times may be guesses), but they stayed off after it was confirmed, so no reminder or changes were sent. Confirming it (Edit flight, when AeroDataBox then knows it, or "Details are right" on an upcoming flight) now turns them on, and upcoming flights that were confirmed before get them back (migration 9). Turning them off yourself still wins.

## 1.9.0 (2026-12-16)

- Forwarded e-mails are kept on your Umbrel, so the source is at hand when a flight needs correcting. A flight from an e-mail has "Source e-mail" on its page (Settings → Import from e-mail: click the subject): the e-mail's text, its attachments to open or save (PDFs as PDFs) and the original (.eml) to open in any mail app. An e-mail is kept as long as a flight added from it exists (otherwise among your last 50). Forwarding an e-mail again links it to flights that are already there. E-mails received before 1.9.0 weren't kept.

## 1.8.0 (2026-12-13)

- Confirm details: a flight from a forwarded e-mail that AeroDataBox can't confirm (too far back, or a date that looks off) is still added, with the airports next to the flight number when AeroDataBox's airport list knows them (else blank), and marked "Confirm details" in the lists and on its page, with Edit flight and "Details are right". Before, such a flight was only added when it was in the past and both airports were found. The notification lists them with the year and "(confirm details)". Flights added that way since 1.5.5 are marked too (migration 7). Less sure guesses by the rules still need AeroDataBox.

## 1.7.1 (not released; shipped in 1.8.0)

- Editing a flight looks it up again at AeroDataBox on the new date: when it's known there (leaving from that airport), its details are filled in and it keeps being checked for changes. Only a flight AeroDataBox doesn't know (e.g. years back) is kept with the times entered, as one added by hand.

## 1.7.0 (2026-12-13)

- Edit a flight (flight page → Your details → Edit flight): number, date, airports, local times and airline. Airports are looked up at AeroDataBox when a key is set (name, country, coordinates, time zone on that date). What AeroDataBox said about the old flight (real times, gates, belt, aircraft, what changed) is cleared, and the flight is then kept like one added by hand: never checked for changes again. For an old booking added on the wrong year.

## 1.6.1 (2026-12-13)

- Ships the 1.5.5 changes below (more e-mail attachments, past flights AeroDataBox doesn't know). They were merged after 1.6.0 was pinned, so no released image had them.

## 1.6.0 (2026-12-12)

- Statistics: a new screen in the side rail (bottom bar on a phone) with all your flights, past and upcoming, for one year or all of them. Headline figures (flights, distance, time flying, airports, countries, airlines), every route on one map (thicker lines for routes you fly more often), flights per month or year, punctuality from real times (on time, average and worst delay, cancelled and diverted), top airports, routes, airlines, aircraft and countries, and records (longest, shortest, earliest departure, first flight, busiest month).
- Worked out on your Umbrel from the flights you have (`GET /api/stats`, your own flights only). A missing distance is worked out from the airports' coordinates.

## 1.5.5 (not released; shipped in 1.6.1)

- E-mail import reads more attachments: calendar files (.ics), Apple Wallet passes (.pkpass), Word files (.docx), HTML and text files, and e-mails attached to the e-mail (with their own date). Attachments that come as a Uint8Array (some text parts) were skipped before. Up to 6 attachments, 5 MB each; pictures still can't be read.
- A past flight AeroDataBox doesn't know (its plans don't reach far back) is added from the e-mail: the two airports next to the flight number (or the AI's), each confirmed at AeroDataBox's airport list, the local times if given (else midday), the distance, and a note saying where it came from. It is kept like a flight added by hand and never checked for changes. Future flights still need AeroDataBox.

## 1.5.4 (2026-12-12)

- E-mail import keeps a forwarded booking's own year: a date with only day and month ("Sun 1 Jun") is read from when the booking was first sent (the forwarded message's Date / Sent / Data line, else the e-mail's Date), not from today. The local AI is told the same date. Before, an old booking forwarded now could be added on this year's date, since AeroDataBox knows a regular flight number on any day.

## 1.5.3 (2026-12-12)

- E-mail import adds past flights too (from 2000 on), so forwarding old bookings builds up the history of your trips. Flights more than a year ahead are still left out.

## 1.5.2 (2026-12-12)

- E-mail import: the local AI answers in about a minute instead of giving up after 5. Thinking models (qwen3, deepseek-r1) are asked to answer directly, the answer is streamed (no 5-minute wait for the first byte), links and long tracking codes are left out of what the model reads, and the context is 4096 tokens.

## 1.5.1 (2026-12-12)

- Re-release of 1.5.0 so umbrelOS installs it: 1.5.0's manifest reached the app store before its image was pinned, so devices that updated right away kept running 1.4.0 under the 1.5.0 label. No code change.

## 1.5.0 (2026-12-12)

- Import from e-mail: forward a booking confirmation to the address in Settings → General → Import from e-mail and MyFlights adds its flights, checks them at AeroDataBox and sends you a notification. Google Calendar follows as usual.
- Only e-mails from the addresses you list there are accepted (verified by Cloudflare's mail server: SPF for the sender, or DMARC/DKIM for the From address), and each person's flights go to their own account. Flights come from the existing rules; when those aren't sure, the local AI (Ollama, through AI Queue) reads the e-mail, and its answer only counts as flight number + date pairs that AeroDataBox must confirm and whose airport the e-mail must name.
- A Cloudflare Email Worker (`email-worker/`) passes each e-mail to `POST /api/inbound/email`, signed with HMAC-SHA256 and a timestamp (`INBOUND_EMAIL_SECRET`). Flights added from e-mail are checked for changes like any other.

## 1.4.0 (2026-12-12)

- Google Calendar sync: sign in with Google once in Settings → General → Google Calendar and pick a calendar, also one shared with you. Your flights go straight into it and change there within a minute of changing here: delays, gates, cancellations, new and deleted flights. Seat, booking reference and notes stay in the app.
- An admin sets MyFlights up with Google once; the steps are on the same screen. The calendar address (now called Calendar address) stays for other calendar apps.

## 1.3.2 (2026-12-12)

- Settings → General → Calendar always shows your calendar address, with Copy, so you can add it again or give it to someone who shares your calendar. An address made with 1.3.0 or 1.3.1 couldn't be shown: make a new one once (Make a new address), then subscribe with it.

## 1.3.1 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 1.3.0 (2026-12-11)

- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 1.2.0 (2026-12-10)

- Your flights in Google Calendar: Settings → Calendar makes a private calendar address that Google Calendar (or Apple Calendar, Outlook) subscribes to. Times, terminals, gates, delays and cancellations follow your flights; seat, booking reference and notes stay in the app.
- Each flight has an Add to Google Calendar button, which opens Google's new-event page with the flight filled in.

## 1.1.1 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 1.1.0 (2026-12-09)

- Settings → APIs: the AeroDataBox (RapidAPI) key in one list, the same as in the other apps. Your saved key keeps working.

## 1.0.0 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.
- Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).

## 0.4.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 0.3.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Each person has their own flights and sees only those. What was already in the app now belongs to the first account.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- The flight data key and how flights are checked are for admins; notifications and reminders are set per person.

## 0.2.2 (2026-12-02)

- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 0.2.1 (2026-12-02)

- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 0.2.0 (2026-12-02)

- The route is drawn on a real map (OpenStreetMap), with the estimated position while in the air. Your Umbrel fetches and keeps the map pieces, so your browser only talks to MyFlights.

## 0.1.0 (2026-12-01)

- First release: flights looked up at AeroDataBox (RapidAPI key, encrypted), added by hand, or found in a
  booking PDF / boarding pass / e-mail text; upcoming and past lists, flight details with terminal, gate,
  check-in, belt, timeline of changes and route map; automatic checks paced by time to departure; ntfy
  notifications (delays, cancellations, diversions, gates, departure, landing, day-before reminder) in en/pt;
  account, sessions, CSRF, headers, logging, public address, export and delete-all from the shared base.
