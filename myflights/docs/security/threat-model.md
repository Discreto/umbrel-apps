# MyTrips (formerly MyFlights) threat model

MyFlights holds your flights (numbers, dates, airports, times, seat, booking reference, notes), your RapidAPI
key and your ntfy settings.

- **Entry points:** `/api/flights*` (list, lookup, add, add by hand, details, edit, refresh, delete, extract
  from a PDF or text), `/api/settings/flights`, `/api/settings/ntfy/test`, `/api/settings/public-address`,
  `/api/security/events`, `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`, `/health`. All but
  `/health` and sign-in need a session. The background checker runs inside the app (no entry point).
- **Trust boundaries:** the browser; AeroDataBox (fixed host `aerodatabox.p.rapidapi.com`, answers are
  untrusted data); the ntfy server you choose; uploaded documents (untrusted).
- **Data:** flight details; the RapidAPI key and ntfy token (AES-256-GCM, shown only as …last4); settings.
- **Abuse cases and mitigations:**
  - SSRF through the ntfy server: http(s) only, no credentials/path/query, unspecified, link-local (incl.
    cloud metadata) and multicast addresses refused after DNS and checked again before each send; redirects
    refused; 15 s timeout. Private LAN addresses are allowed on purpose (self-hosted ntfy). The topic is
    `[A-Za-z0-9_-]{1,64}` and URL-encoded. AeroDataBox: fixed host, no redirects, 20 s timeout, 2 MB cap.
  - Malicious AeroDataBox answers: every field is type-checked, length-capped, stripped of control
    characters and `< >`; airport codes and country codes must match their formats; flight numbers are
    re-validated; at most 10 legs are read. React renders everything as text.
  - Malicious PDFs: 5 MB cap (413), must start with `%PDF-` (415), pdfjs 6 with fonts not rendered, no XFA,
    20 pages and 200,000 characters at most; only flight number + date suggestions come out. Pasted text is
    capped at 60,000 characters (64 KB body limit).
  - Quota and cost abuse: lookups and adds 60/hour, manual refresh 30/hour, extraction 30/hour; automatic
    checks are paced by time to departure, stop after landing, at most 30 per run, and stop at the first
    quota or key error. The month's call count is shown in Settings.
  - Adding is re-checked server-side: the browser sends only number, date and departure airport; the flight
    is looked up again rather than trusting the browser's copy.
  - Changing where data goes (RapidAPI key, ntfy server/topic/token) needs the password again (A06-4);
    deleting all data needs the password and typing DELETE.
  - Notifications contain flight number, airports and times only; the README and Settings warn that a topic
    on public ntfy.sh is readable by anyone who knows it, and offer a random topic.
  - IDOR: single owner account; every id is looked up and 404s when unknown or malformed.

## Map tiles (0.2.0)

- (2.3.0 adds the style to the path, see "Map styles and photos of places".) `GET /api/map-tiles/:z/:x/:y` (session + CSRF guard): z 0-10, x/y inside the grid, all three integers only;
  fetched from the fixed host tile.openstreetmap.org with a descriptive User-Agent (OSM policy), redirects
  refused, 10 s timeout, 512 KB cap, PNG checked by its bytes; cached under DATA_DIR/tiles/<z>/<x>/<y>.png
  (path from the integers only, 0600) for 30 days; 600 requests per minute per user. The browser never
  contacts the tile server.

## Flights from forwarded e-mails (1.5.0)

- Entry point: `POST /api/inbound/email`, no session and no CSRF check (a mail server has neither), mounted
  before both with its own 10 MB body limit and 30 requests/hour per IP. 404 while `INBOUND_EMAIL_SECRET` is unset.
- Trust boundary: the Cloudflare Email Worker (`email-worker/worker.js`) is the only caller. It signs
  `v1:<unix time>:<envelope from>:<envelope to>:<sha256(body)>` with HMAC-SHA256; the app checks it in constant
  time, within ±5 minutes, and refuses a signature seen before (replay) [A08-2]; an e-mail seen before (same
  Message-ID or body) is never read twice. Through the tunnel, a separate Cloudflare Access app covers only this
  path and admits only the Worker's service token; the rest of the host keeps the family's Access login.
- Who: an e-mail is accepted only when an address a person listed in Settings is proven by Cloudflare's own
  verdicts in the topmost (ARC-)Authentication-Results header, authserv-id `mx.cloudflare.net`: the envelope
  sender with SPF pass, or the From address with DMARC pass / aligned DKIM pass. Lower such headers, which the
  sender could have written, are ignored. Unknown, unproven or ambiguous: 403, and the Worker bounces it. Each
  address belongs to one person (409 for anyone else; removing someone else's is 404); their flights go to them.
- Content is data [A05, L-01, L-02]: postal-mime with part, depth and header limits; HTML is turned into text,
  never rendered; at most 3 PDFs (pdfjs, as for uploads). The rules in extract.ts are trusted only when sure
  (`SURE_SCORE`); otherwise the local model (AI Queue or Ollama, addresses from the environment only, never from
  a person [A01-4]) is asked, with no tools, for JSON that is read only as flight number + date pairs, each
  validated (format, 2000-01-01 to a year ahead, so past trips count too; at most 6). Every pair, from either source, must be known to
  AeroDataBox and one of its airports must be named in the e-mail before it is added, so neither an injected
  instruction nor a made-up answer can add an unrelated flight.
- Attachments (1.6.1): PDF, .ics, .pkpass and .docx (ZIP: central directory only, ≤ 2 MB per inflated file via
  `maxOutputLength`, so no zip bomb), HTML/text and one level of attached e-mail; at most 6, 5 MB each.
- Past flights AeroDataBox doesn't know (1.6.1) are added from the e-mail: both airport codes must exist in
  AeroDataBox's airport list; number, date and times are validated; stored as a hand-entered flight (never
  refreshed) with a note. Only past dates: a future flight still needs AeroDataBox's confirmation.
- Data: the e-mail itself is not kept; the subject, time, result and flights added are (newest 50 per person,
  deleted with the person). Logs carry ids, outcomes and verdicts, never addresses or text [A09-2].
- Abuse: AeroDataBox calls are bounded by 6 per e-mail and the hourly limit; a flooded inbox can't reach the
  app without passing Cloudflare and the signature.
- Dependency added: `postal-mime` 4.2.1 (MIT-0, no dependencies; by the author of Nodemailer; recommended in
  Cloudflare's own Email Workers docs), checked on the npm registry for name, maintainer and recent release.

## Statistics (1.6.0)

- Entry point: `GET /api/stats?year=&scope=` behind the session middleware (deny by default) and CSRF guard;
  read-only. The query is fixed SQL scoped to `owner_id = <signed-in person>` [A01-2], so nobody sees another
  person's figures; tests cover 401 without a session and two people's separate totals.
- Input: `year` (`all` or 1950-2100) and `scope` (`all|past|upcoming`) checked by a strict zod schema, anything
  else 400 [A05-4]. Output is numbers, airport/airline/aircraft names already stored, and flight ids of the
  person's own flights; the browser renders them as text (React escaping, no HTML) [A05-3].
- Cost [A06-3]: at most 2,000 flights per person (existing cap), aggregated in memory, top lists capped at 10,
  the map at 300 airports / 500 routes; 120 requests a minute per IP. No outside calls (the map uses the
  existing cached tiles route). No new dependencies, no migration.

## Edit a flight (1.7.0)

- Entry point: `PUT /api/flights/:id/details` behind the session middleware and CSRF guard; the flight is loaded
  by id AND `owner_id = <signed-in person>`, so someone else's flight is 404 [A01-2]. Tests cover 401 without a
  session, 403 without the CSRF header, 404 for another person's flight and 400 for bad input.
- Input: strict zod schema [A05-4]: flight number (existing cleaner), real YYYY-MM-DD date, two different
  3-letter airport codes, HH:MM times, offsets −720…840 min, airline as plain text ≤ 80 characters. The arrival
  must come after the departure. Parameterised SQL only [A05-1]; one transaction for the update and the cleared
  change history [A10-4].
- Outbound (1.7.1: first one flight lookup for the new number and date, as when adding; its answer is parsed
  like any other lookup): at most two AeroDataBox airport lookups (fixed host, code checked as `[A-Z]{3}` before it goes in the
  path, 20 s timeout) under the existing flight-lookup limit (60/h) [A06-2, A06-3]. No user-supplied URLs.
- Abuse: editing only changes the person's own flight; when AeroDataBox doesn't know it on the new date it becomes
  `source = 'manual'` so the background checker never overwrites the times entered. Logged as `flight_edited` (flight id only) [A09-1]. No new dependency, no migration.

## Confirm details (1.8.0)

- Flights from an e-mail that AeroDataBox can't confirm are added for sure pairs (rules' high score, or the local
  AI) with `needs_confirm = 1`, `source = 'manual'` (never checked), notifications off; airports only when
  AeroDataBox's airport list knows the codes, else blank. Same sender proof, signature and per-e-mail cap (6) as
  before, so a stranger still can't add flights; the worst a forged-looking but proven sender can do is add up to
  6 flagged flights to their own account. Less sure rule guesses still need AeroDataBox.
- `PATCH /api/flights/:id` takes `confirmed: true` only (literal), owner-scoped like the rest; tests cover 400 for
  `false`. Migration 7 adds the column (default 0) and marks earlier e-mail-only flights by their fixed note text;
  idempotent through the migration table.

## Source e-mails (1.9.0)

- Data: each accepted e-mail (sender already proven, signature checked, ≤ 10 MB) is written as received to
  `<data>/email/<importId>.eml`: name is the server's own UUID, never from the e-mail [A01-6, A05-6]; folder 0700,
  file 0600; written to a temporary file and renamed [A10-4]. It stays on the Umbrel, inside the app's data
  (backed up with it). Kept while a flight added from it exists, else among the person's newest 50 imports; files
  whose import is gone (pruned, person deleted) are swept on each new e-mail. Never logged [A09-2].
- Entry points (session + owner-scoped, 404 for anyone else's or a missing file [A01-2], 120/h per IP [A06-2]):
  `GET /api/email-import/:id/source` (subject, sender, date, text, attachment list as JSON; the browser renders
  them as plain text, no HTML [A05-3]), `/original` and `/attachments/:n` (0–49). Downloads are
  `Content-Disposition: attachment` with a sanitised name, `application/pdf` only when the bytes start like a PDF,
  else `application/octet-stream`, plus `Content-Security-Policy: sandbox` and `nosniff`, so an attachment can't
  run in the app's origin. Parsing reuses postal-mime with the same limits as the import.
- Tests: owner reads text and downloads (headers checked), another person 404, no session 401, bad ids 404,
  file mode 0600. No new dependency; migration 8 adds `flights.email_import_id`.

## Notifications after confirming (1.9.1)

- No new entry point. Confirming a flight (owner-scoped PUT details / PATCH `confirmed: true`) may set the person's
  own flight's `notify` to 1; an explicit `notify` in the same request wins. Migration 9 is a single idempotent
  UPDATE on upcoming checked flights whose fixed e-mail note marks them as imported unconfirmed.

## Trips and bookings (2.0.0, MyTrips)

- **Entry points:** `GET /api/trips`, `GET|PATCH|DELETE /api/trips/:id`, `POST /api/bookings`,
  `GET|PUT|PATCH|DELETE /api/bookings/:id`, `PUT /api/{flights|bookings}/:id/trip`; `tripId` on `POST /api/flights`
  and `/api/flights/manual`. All behind the session and CSRF middleware; nothing new is public or whitelisted.
- **Trust boundaries:** the browser (every field); the local AI's answer for booking e-mails (untrusted, like the
  e-mail itself).
- **Data:** booking names, places, addresses, confirmation codes, details and notes; the trip a flight or booking is in.
- **Abuse cases and mitigations:**
  - Reading, changing or moving into someone else's trip or booking (IDOR): every query carries `owner_id`; a trip
    id sent with a new or moved item is checked the same way; unknown and others' ids are both 404 [A01-2].
    Tests: `tests/trips.test.ts` (no session 401, other person 404, cross-site 403).
  - Markup or control characters in a name reaching the screen or the calendar feed: plain-text schemas (no `<`, `>`
    or control characters, length limits), React escaping, iCalendar escaping in `ics.ts` [A05-3, A05-4].
  - Bad dates and time zones: dates must round-trip, times are HH:MM, time zones must be a known IANA name or UTC
    (checked with `Intl`, never used in a path or query) [A05-4].
  - Filling the disk: at most 2000 bookings per person, 500 trips listed, 2000 calendar events [A06-3].
  - The AI inventing or injecting a booking: its answer is only read as typed fields (known kinds, real dates in
    range, plain text, at most 6); a booking is added only when its name or code appears in the e-mail itself, and is
    marked "Confirm details" when its date isn't in the e-mail or its time or time zone had to be guessed [L-01, L-02].
  - Leaking codes through calendars: the feed and Google events leave out confirmation codes, details and notes, as
    for flights.
  - Losing data on update: migration 10 only adds tables and a nullable column; the start-up grouping only fills in
    `trip_id` where it is empty and is idempotent [U-11]. The Umbrel app id, data folder, key label and storage
    prefix stay `myflights`.
- **Logged:** `booking_added`, `booking_edited`, `delete` (booking, trip) with ids and kinds only [A09-1, A09-2].

## Expenses (2.1.0)

- Entry points: `POST/PUT/PATCH/DELETE /api/expenses[/:id]`, `GET /api/flights/:id/expenses`,
  `GET /api/bookings/:id/expenses`, and expenses inside `GET /api/trips/:id`. All behind the session and CSRF
  middleware; nothing new is public. No new outbound connection: amounts are kept in the currency they were paid in
  and totalled per currency, so no exchange-rate service is called.
- Trust boundary: the browser. An expense, and the trip, flight or booking it is for, is always looked up together
  with the signed-in person (`owner_id`); someone else's is a 404 [A01-2].
- Data: amount as a whole number of the currency's smallest unit (never a float), a currency from the server's own
  ISO 4217 list, a category from a fixed list, a real date, plain text without markup [A05-4]. At most 5000 per
  person [A06-3].
- Costs from e-mails: the text comes from an e-mail that already passed the sender and signature checks. It is only
  matched against fixed patterns (a "total" label with an amount and currency after it); the AI is not asked, so it
  can't make up an amount. At most one cost per e-mail, only when the e-mail added or is the source of a flight or
  booking. When totals differ, the currency is ambiguous or it covers several kinds of booking, it is marked
  "Confirm amount". The worst a proven sender can do is put one wrong amount in their own trip.
- E-mails kept since 1.9.0 are read once for a cost after the update. Each is marked as read before it is parsed, so
  a damaged one can't cause a restart loop [A10-3].
- Abuse cases: IDOR (owner on every query), overflow or rounding (integers, capped), markup in a description (refused,
  and React escapes), a deleted cost coming back (each e-mail is read for a cost only once).
- Logged: expense added/edited/deleted with ids and category only, never amounts or descriptions [A09-2].

## Trip cover photos and the new look (2.2.0)

- Entry points: `PUT|GET|DELETE /api/trips/:id/cover`, behind the session and CSRF middleware like every other route;
  nothing new is public. Trips also carry the airports of their flights (already stored) so the screens can draw the
  route. The look itself is browser code only. No new outbound connection: photos come from the person's device, and
  maps use the existing `/api/map-tiles`.
- Trust boundary: the browser. The upload is untrusted bytes; the trip is looked up with `owner_id`, so someone else's
  trip or photo is a 404 [A01-2].
- Data: one photo per trip, which may show people or places. The browser shrinks it to 1600 px and saves it anew as
  JPEG before sending, which also drops the camera's metadata (GPS position).
- Abuse cases and mitigations:
  - A file that isn't a picture (HTML, SVG with script): only JPEG, PNG and WebP by their first bytes, never by the
    name or the content type sent; served with the type from those bytes, `nosniff` and the app's CSP [A05-6].
  - Path traversal: the file name on disk is a random UUID made by the server, kept in the database and checked again
    before use; nothing from the request is in a path [A01-6].
  - Filling the disk: 3 MB per photo, one per trip (the old one is removed), 30 uploads per 10 minutes per person
    [A06-2, A06-3]. Photos whose trip is gone are swept on deletion and at start-up.
  - A crash while saving: written to a temporary file and renamed, then the trip points to it; a file nothing points to
    is swept at the next start [A10-4].
- Logged: `settings_change` with the trip id when a photo is set or removed, never anything about the photo [A09-2].

## Map styles and photos of places (2.3.0)

- Entry points: `GET /api/map-tiles/:style/:z/:x/:y`, `GET|PUT /api/settings/maps`, `GET /api/trips/:id/cover/photos[?q=]`,
  `GET /api/trips/:id/cover/photos/:photo`, `POST /api/trips/:id/cover`. All behind the session and CSRF middleware; trips
  are loaded with their owner, so someone else's is 404 [A01-2, A01-5]. Settings are each person's own.
- Trust boundary: the tile servers, Wikipedia and Wikimedia Commons. The browser never talks to them (CSP stays 'self').
  A style is a name from a fixed list that picks a fixed host. Photo addresses come from Commons' answer and must be https
  on thumb.wikimedia.org or upload.wikimedia.org; redirects are refused, 10 s, size caps (tiles 512 KB, JSON 2 MB,
  photos 3 MB) [A01-4, A06-3]. The browser can only name a photo by the number of one already listed.
- Content: tiles and photos are checked by their first bytes and served as that type with nosniff [A05-6]. Author and
  licence are stripped to plain text, length-limited and rendered by React; links only to Commons and Creative Commons.
- Data that leaves: the city and country name, or the words typed in the photo search (letters, digits and simple
  punctuation; search operators are removed). Never dates, flights, names or the person's address. It is on by default
  and can be turned off in Settings.
- Abuse cases: SSRF (above), flooding Wikimedia (one request at a time, its Retry-After respected, answers kept, rate limits
  per address), filling the disk (one photo per trip; tiles only for the zooms and styles people look at), a photo
  found late replacing the person's own choice (the update only applies to automatic covers).
- Satellite tiles (EOX, CC BY-NC-SA 4.0) are for non-commercial use.
- No new dependency. Migration 13 adds columns only.

## Planned trips without internet (2.4.0)

- Entry points: none on the server; no route, permission or outgoing connection changes. New in the browser: a service worker
  (`/sw.js`) and IndexedDB, both only on https and only for this address.
- Trust boundary: the device. A saved copy is readable **without signing in**, as the sign-in needs the Umbrel. Anyone holding
  the unlocked device can read it: accepted by the owner, and said next to the button.
- Limits on that: nothing is saved until the person presses the button on that device; signing out clears everything first, even
  without a connection; someone else signing in on the browser clears it too. Each renewal checks in the same
  transaction that the copy (or the choice) is still there, so one running during a sign-out can't bring it back.
- Not covered: a lost device can't be cleared from afar ("sign out other devices" ends its session, not its copies).
- The service worker never stores or answers `/api/` or `/health`, and never keeps a redirect, an error or another page (Umbrel's
  login) in the app's place (tested).
- Shown by React as text, like the live data. Nothing can be changed offline, so there is nothing to merge.
- Data kept: planned trips with times, addresses, seats, booking references and notes. Costs, e-mails, covers, maps and the
  history of changes are left out (tested). The choice covers every planned trip and lasts until it is removed.

## Keys from MyKeys (2.5.0)

- Asked for every minute at an address set by the package, in AES-256-GCM boxes under this app's own secret, so no other
  container can read or fake an answer. The copy is stored encrypted like an own key and never returned by a route.
- The app lets go of its own key only when MyKeys says it has it. While MyKeys answers, keys can't be changed here (409).
- A key arriving or leaving never changes which service is used. See `mykeys/docs/security/threat-model.md`.

## E-mail cost and adverts (2.5.2)

- No new entry point or data. The cost rule's "not a total of taxes" check now looks at the same line only (fixed
  regex, no user-controlled pattern; input is the e-mail text already bounded by the import). Hotels and cars the
  local AI lists need a stay/rental word within 400 characters of their name or reference: fewer made-up bookings
  from adverts [L-01, L-02]. Migration 14 re-reads kept e-mails that gave no cost, once, with the same bounded parser.
