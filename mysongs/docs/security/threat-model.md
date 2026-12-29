# MySongs threat model

MySongs holds each person's songs (title, artist, lyrics, key, notes, line timings) and setlists. Nothing in it is
a secret, but it is private: lyrics are usually someone's copyright, and notes and gig dates are personal.

- **Entry points:** `/api/songs*` (list, add, read, edit, timing, delete), `/api/setlists*` (list, add, read, stage
  copy, edit, delete), `/api/settings/public-address`, `/api/security/events`, `/api/export/all`,
  `/api/data/delete-all`, `/api/auth/*`, `/api/admin/*`, `/health`. All but `/health` and sign-in need a session;
  state changes pass the CSRF guard. The app makes no outbound requests (except Pocket ID, when set up).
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
  - Service worker: caches only the app's own static files (page, scripts, styles, font, icons), never `/api/`
    answers, and never a page that is a redirect or an error (Umbrel's login page can't take the app's place).
  - A song file picked for "Teach the timing" is played from the device (`blob:`) and never uploaded; the CSP allows
    media from `blob:` and the app itself only.
  - Deleting all data needs the password and typing DELETE; the export needs the password.
