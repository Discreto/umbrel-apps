# Changelog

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
