# MyFlights threat model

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

- `GET /api/map-tiles/:z/:x/:y` (session + CSRF guard): z 0-10, x/y inside the grid, all three integers only;
  fetched from the fixed host tile.openstreetmap.org with a descriptive User-Agent (OSM policy), redirects
  refused, 10 s timeout, 512 KB cap, PNG checked by its bytes; cached under DATA_DIR/tiles/<z>/<x>/<y>.png
  (path from the integers only, 0600) for 30 days; 600 requests per minute per user. The browser never
  contacts the tile server.
