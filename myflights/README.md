# MyFlights

Your flights on your own Umbrel, with delays, cancellations and gate changes sent to your phone.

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
- **Route map** with the estimated position while in the air (from the times, not live tracking).
- English (UK) and Portuguese (Portugal); own account (username + password, recovery codes), Settings →
  Public address, export and delete-all, the same design and security base as the other apps of this store.

Not yet: reading flights from a mailbox you forward bookings to (IMAP). Planned for a later version.

Install, development and release work like MyParcels (`../myparcels/README.md`), with `myflights` as the
name and port 3969 on Umbrel.
