# Changelog

## 1.6.0 (2027-01-01)

- Keys can come from the app MyKeys: `server/src/mykeys/` asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409). Without MyKeys nothing changes.
- The tracking service in use is written down, so keys coming and going never switch it.

## 1.5.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- The start screen opens with the package that arrives next as a large cover, then your figures and the rest.
- Web app only: no server, API or data change.

## 1.4.1 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 1.4.0 (2026-12-16)

- A package's Details are read-only (what it is, shop, carrier, tracking number, postcode); **Edit** shows the fields with Save and Cancel, and Delete package moved there. No API change.

## 1.3.1 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 1.3.0 (2026-12-10)

- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 1.2.1 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 1.2.0 (2026-12-09)

- Settings → APIs: the pkge.net and 17TRACK keys in one list, the same as in the other apps. A new key is still checked with the service before it is saved.
- Tracking service now only chooses which of your services is used.

## 1.1.0 (2026-12-09)

- Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before. The notification code is now shared by CV Matcher and MyParcels (scripts/sync-ui-kit.mjs).

## 1.0.0 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.
- Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).

## 0.11.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 0.10.0 (2026-12-03)

- The postcode now takes the country code too, the way the tracking service asks for it: NL-1234AB, FR-75001, GB-SW1A 1AA. A Dutch postcode on its own still works and gets NL- added.
- Packages refused with “The 'param' field is required” now say plainly that the carrier needs the country and postcode, and where to add them. Saving them under Details sends the package again straight away.

## 0.9.0 (2026-12-03)

- Packages the tracking service couldn't place (“Carrier cannot be detected”) are now sent with their carrier. The carrier you enter under Details goes along from the start; without one, the app tries the carrier the number looks like (PostNL, DHL).
- Changing the carrier under Details registers the package again with that carrier straight away.
- If the carrier still can't be worked out, the package says so plainly and asks you to enter it under Details.

## 0.8.1 (2026-12-03)

- “Check now” on a package shows what the tracking service answered (for example that it needs the postcode, or has no news yet) instead of “Something went wrong”, and the page refreshes with what was found.

## 0.8.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Each person has their own packages and sees only those. What was already in the app now belongs to the first account.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- The tracking service, its key and how often packages are checked are for admins; notifications are set per person and go to whoever follows the package.

## 0.7.3 (2026-12-02)

- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 0.7.2 (2026-12-02)

- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 0.7.1 (2026-12-02)

- A postcode added or corrected after the package was added now reaches pkge.net: the package is added again with it. Before, it was only kept in MyParcels, and PostNL shares nothing without it.
- When the carrier hasn't sent anything for a few hours, the package says so and what usually helps (the postcode for PostNL, checking the number and carrier, or the carrier's own tracking page).
- The tracking service's answer now names the carrier it asked, and when a refresh is possible again is shown in full.

## 0.7.0 (2026-12-02)

- Packages update again (for real this time): while pkge.net refreshes a package it answers “status −1” with a placeholder checkpoint, and the app took that for news, replacing what it knew. It now ignores the placeholder and keeps the last real status.
- Faster news: after asking pkge.net to refresh, the app reads the result 15 minutes later instead of at the next regular check, hours later.
- When the carrier's latest update says “delivered” (also “bezorgd”, “zugestellt”, “entregue” and more) the package shows as delivered, even if pkge.net's own status lags behind.
- Each package shows the tracking service's last answer, and each check is written to the app's log, so a package that doesn't move can be explained.

## 0.6.0 (2026-12-02)

- Packages update again: the app asked pkge.net to refresh and read the answer straight away, while the refresh was still running, so it kept seeing “being updated”. Now it reads the finished result first, and never replaces what it knew with “being updated”.
- Phone notifications when a package is on its way, out for delivery, ready to pick up, delivered or has a problem: with the ntfy app, and/or Home Assistant (a webhook automation sends it to the Home Assistant app).
- Name the carrier yourself when it isn't recognised (when adding, or on the package).
- “Track at …” opens the carrier's own tracking page for the package (PostNL, DHL eCommerce, DHL Express, DPD, GLS, UPS, FedEx, Amazon and more; others via 17TRACK).

## 0.5.0 (2026-12-01)

- Portuguese dictionary; dates follow the language; kit: flags, i18n, collapsible panel, one scrollbar.

## 0.4.0 (2026-11-30)

- Carrier logos: GET /api/carrier-logo/:key (session required) serves the carrier's own website icon,
  fetched once by the server and cached in DATA_DIR/logos. The key comes from a fixed list of ~30 carriers
  (track/logos.ts); the request never carries a domain. Fetcher copied from MyFinances (SSRF-safe: public
  hosts only, DNS answers checked and pinned, redirects re-checked, 6 s, size caps, PNG/JPEG/ICO by magic
  bytes, no SVG). Packages carry a `logo` key; the UI falls back to initials.

## 0.3.0 (2026-11-30)

- pkge.net as a tracking service (default when its key is set): POST /packages?courierId=-1 (carrier detection;
  PostNL postcode as form field zip + destinationCountry NL), POST /packages/update + GET /packages per check
  (903/909 = not now), DELETE /packages on received/delete, GET /couriers/enabled to test a key (no quota).
  Status map 0-2 waiting, 3/9 in transit, 4 pickup, 5 delivered, 6 failed, 7 problem, 8 announced. Codes
  900/904/905 explained; 401 key refused; 429 rate limit; 5xx outage; 404 re-adds the package.
- Settings: PUT /api/settings/provider, PUT|DELETE /api/settings/keys/:provider, POST .../test (pkge, 17track);
  switching resets registration of packages on the way.

## 0.2.1 (2026-11-30)

- Setup: displayName optional (defaults to the username); the form asks only username + password.

## 0.2.0 (2026-11-30)

- Public address setting (GET/PUT /api/settings/public-address, PUT needs a recent password): page
  navigations (GET/HEAD, Sec-Fetch-Mode navigate or Accept text/html, not /api or /health) through
  another host are redirected (302) to the owner's https origin with the same path. Never when the
  request came through Cloudflare (cf-ray, cf-connecting-ip, CDN-Loop), already on that host, or with
  ?local. Target only from the setting (no open redirect); "//" paths become "/".

## 0.1.0 (2026-11-30)

- First release. Packages with 17TRACK (v2.2: register, gettrackinfo, stoptrack, getquota; fixed host,
  20 s timeout, 4 MB answer cap, defensive parsing). PostNL/DHL recognised locally from the number's shape;
  PostNL postcode sent as 17TRACK's `param`.
- Groups (delivered, today, attention, on the way, waiting), timeline, automatic checks every 2-48 hours
  (delivered once a day), confirm received → archive (+ stoptrack), restore, delete.
- Same account, session, CSRF, headers, logging and data-export base as CV Matcher; 17TRACK key AES-256-GCM.
