# MySongs threat model

MySongs holds each person's songs (title, artist, lyrics, key, notes, line timings, one sound file) and setlists. Nothing in it is
a secret, but it is private: lyrics are usually someone's copyright, and notes and gig dates are personal.

- **Entry points:** `/api/songs*` (list, add, read, edit, timing, delete), `/api/songs/:id/audio*` (add, play,
  shift, remove), `/api/setlists*` (list, add, read, stage
  copy, edit, delete), `/api/settings/public-address`, `/api/security/events`, `/api/export/all`,
  `/api/data/delete-all`, `/api/lyrics*` (search, get), `/api/settings/apis*`, `/api/auth/*`, `/api/admin/*`, `/health`. All but `/health` and sign-in need a session;
  state changes pass the CSRF guard. Outbound requests: Pocket ID, when set up, and
  Spotify81 on RapidAPI, when an admin saved its key and someone searches.
- **Trust boundaries:** the browser; the copy of a setlist kept in the browser for a gig (below); lyrics files the
  person imports (untrusted text).
- **Data:** songs and setlists carry `owner_id`; every query is scoped to the signed-in person.
- **Abuse cases and mitigations:**
  - Another account reading or changing a song or setlist (IDOR): loaded with `owner_id = me`; unknown, malformed
    or someone else's id → 404. A setlist can only name the person's own songs (someone else's song id → 400, the
    same answer as an unknown one).
  - Stored XSS through lyrics, titles or imported files: control characters refused, everything rendered by React as
    text, never as HTML; CSP without inline scripts. Files are read as text in the browser (at most 200 KB each) and
    sent through the same validated route as typed lyrics.
  - Slow parsing of hostile lyrics (ReDoS): at most 20,000 characters and 600 lines of 500 characters; the parser
    works line by line with bounded patterns.
  - Resource abuse: 2,000 songs and 300 setlists per person, 200 entries per setlist, 256 KB request bodies on the
    song routes and 64 KB elsewhere.
  - **Downloaded setlists.** "Download for the gig" keeps songs in the browser's storage, readable without signing
    in: that is its purpose, as a session that expires at the venue must not close the lyrics. So it is only done
    on request, per device; it holds lyrics and timings only (no session, no account data beyond the username);
    signing out removes it, and so does another person signing in on the same browser. Anyone holding the unlocked
    device can read those lyrics: accepted, and said on the button's help text.
  - **Keep everything (1.1.0).** One choice per device that keeps all songs and setlists, also later ones, with the same
    exposure as above and said next to the button. The choice is checked again in the transaction that writes, so a
    renewal running during a sign-out can't bring anything back; another person signing in clears all of it. No new route.
  - Service worker: caches only the app's own static files (page, scripts, styles, font, icons), never `/api/`
    answers, and never a page that is a redirect or an error (Umbrel's login page can't take the app's place).
  - **Finding lyrics (Spotify81).** The host is fixed in code, redirects are refused, TLS is verified, and the only
    inputs are a search text (150 characters, sent as an encoded parameter) and a song id (22 letters and digits):
    no SSRF, and the key can't be sent elsewhere. Answers are untrusted: capped at 2 MB, 25 s, 10 results, 600
    lines of 500 characters, control characters removed, shown as text, and saved only when the person presses Save.
    What the service says in an error is never passed on.
  - The RapidAPI key: only an admin who confirmed the password can set or remove it; stored with AES-256-GCM (key
    derived per install), never sent back (last four characters only), never logged.
  - Spending the owner's plan: searching needs a session and passes the CSRF guard; 40 calls per 10 minutes per
    address. Everyone with an account shares the plan: accepted, and said in Settings.
  - Privacy: RapidAPI sees the search text and the Umbrel's address, nothing about the person. Searches aren't logged.
  - **Song files (1.2.0).** Uploading hostile or oversized files, reading someone else's, filling the disk:
    - Every route loads the song by its owner first (404 otherwise). The body must be `application/octet-stream`, which
      a plain cross-site form can't send, and passes the CSRF guard like every change.
    - 60 MB per file, counted while it comes in whatever the headers say, 4 GB per person, 60 uploads per 10 minutes
      per address. Written straight to disk, so memory stays low; a refused or broken upload is removed at once, and
      a sweep every 6 hours removes files no song has (a deleted person, a crash halfway).
    - The type comes from the first bytes (MP3, M4A, FLAC, OGG, WAV, AAC), never from the name or the browser. The
      file is stored in `data/audio` (0600) under a random id, outside the web root; the person's file name is only
      kept as text. It is served with that fixed type, `nosniff` and a `sandbox` CSP, so it can't run as a page.
      The server never decodes it: only the browser's own player and decoder do.
    - Not encrypted at rest, unlike keys: same as the lyrics in the database. In backups, which grow with them.
    - The app adds what the person has; it doesn't fetch recordings from any service.
  - **Finding chords (1.2.0).** Runs in the browser (a worker file of the app, `script-src 'self'`): the recording goes
    nowhere. At most 15 minutes of sound. What it finds goes through the same validated route as typed lyrics.
  - **Song files on a device (1.2.0).** Taken along only when chosen, with the same exposure as the lyrics. A file that
    comes in after signing out, or after its download was removed, is checked again in the transaction that would
    write it and dropped; signing out and another person signing in clear them with the rest.
  - A song file picked for "Teach the timing" on a song without one is played from the device (`blob:`) and never uploaded; the CSP allows
    media from `blob:` and the app itself only.
  - Deleting all data needs the password and typing DELETE; the export needs the password.

## Keys from MyKeys (1.3.0)

- Asked for every minute at an address set by the package, in AES-256-GCM boxes under this app's own secret, so no other
  container can read or fake an answer. The copy is stored encrypted like an own key and never returned by a route.
- The app lets go of its own key only when MyKeys says it has it. While MyKeys answers, keys can't be changed here (409).
- A key arriving or leaving never changes which service is used. See `mykeys/docs/security/threat-model.md`.
