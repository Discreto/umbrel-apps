# MyTrips (formerly MyFlights)

Your trips on your own Umbrel: flights, hotels, car rentals, trains, buses, ferries, restaurants and activities
grouped into trips, with flight delays, cancellations and gate changes and a reminder before each booking sent to
your phone.

- **Trips**: every flight and booking is in a trip, shown day by day. New ones join a trip by date and place (things
  within 2 days of each other; while away from home, until a flight lands back home, up to 30 days between bookings;
  a flight leaving home again starts a new trip). Rename a trip, move a booking to another trip, delete a trip.
- **Cover photos**: each trip shows a photo of its city or country from Wikimedia Commons, with its credit. Choose another, search
  another place, upload your own (it stays on your Umbrel) or use a map (Trip settings).
- **Map styles** (Settings → General): quiet, standard, humanitarian, cycling, topographic or satellite, for every map.
- **Expenses**: what a trip cost, on the whole trip or on one flight or booking, in any currency (totals per currency,
  nothing converted). The total in a forwarded booking e-mail is added by fixed rules.
- **Bookings that aren't flights**: hotel, car rental, train, bus, ferry, restaurant, activity, other: start and
  optional end in their own time zone, place, address, confirmation code, details and notes; a reminder the day
  before (and before a car's return); in the calendar address and Google Calendar; read from forwarded e-mails by
  the local AI.

The Umbrel app id (`umbrel-apps-myflights`), image (`ghcr.io/discreto/myflights`), data folder and this folder keep
the old name, so 2.0.0 installs as an update of MyFlights and keeps everything.

Flights:

- **Add a flight** by number and date: it is looked up at **AeroDataBox** (through RapidAPI, with your own
  key from its free Basic plan, entered in Settings → Flight data). Or read flights from a **booking PDF or
  boarding pass**, or from **pasted e-mail text** (suggestions you pick from), or add one **by hand**.
- **Upcoming and past flights** with times at each airport (struck-through schedule when it moved), terminal,
  gate, check-in desks, baggage belt, aircraft, distance and duration.
- **Checked automatically**, more often as departure nears (daily → every 3 hours in the last 2 days → every
  20 minutes from 6 hours before until landing), then never again; each check counts towards your plan, and
  Settings shows this month's count. Every change is kept in the flight's timeline.
- **Notifications with ntfy** (ntfy.sh or your own server, e.g. the ntfy app on Umbrel): delays (from a
  threshold you choose), cancellations, diversions, gate and terminal changes, departure, landing with the
  baggage belt, and a reminder the day before; in English or Portuguese.
- **Statistics** of all your flights, past and upcoming, by year: distance, time flying, airports, countries and airlines, every route on one map, flights per month or year, punctuality (from real times) and records.
- **Route map** on OpenStreetMap (tiles fetched and cached by the Umbrel), with the estimated position while in the air (from the times, not live tracking).
- **Google Calendar sync**: each person signs in with Google once (Settings → General → Google Calendar) and picks
  a calendar they can write to, also a shared one. Flights are written there and updated within a minute of a
  change (every write here triggers it, and a sync runs every minute). Scopes: `calendar.events` and
  `calendar.calendarlist.readonly`. An admin creates the OAuth client once in Google Cloud (steps on the screen,
  publish the app "In production" or Google ends the sign-in after 7 days); its secret and each refresh token are
  stored encrypted. Needs the Public address (Google redirects back to it).
- **Calendar address** (Apple Calendar, Outlook, Google): Settings → Calendar makes a private calendar address (iCalendar
  feed) to subscribe to; it lists your flights with times, terminals, gates and delays, not your seat, booking
  reference or notes. The address is shown once and only its hash is stored. Google reads it from the internet, so
  publish the app through your tunnel and switch off "Require Umbrel login" for MyFlights (the app's own sign-in
  keeps everything else private). Each flight also has an **Add to Google Calendar** button.
- English (UK) and Portuguese (Portugal); own account (username + password, recovery codes), Settings →
  Public address, export and delete-all, the same design and security base as the other apps of this store.

Not yet: reading flights from a mailbox you forward bookings to (IMAP). Planned for a later version.

**Booking codes.** There is no free API that turns a booking code (PNR) into flights: bookings live in the
airlines' own reservation systems, and the services that read them are paid or for approved partners only.
Paste the booking e-mail or upload its PDF instead; the flights in it are found and looked up.

Install, development and release work like MyParcels (`../myparcels/README.md`), with `myflights` as the
name (image and Umbrel app id) and port 3969 on Umbrel.
