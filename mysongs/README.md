# MySongs

The words of the songs you sing, your setlists, and a teleprompter for the stage. Self-hosted on Umbrel.

- **Songs:** paste the words, or import `.txt`, `.lrc` (with times) and ChordPro (with chords) files. `[Chorus]` starts a
  section and `[Guitar solo 0:12]` is a break that gets a countdown.
- **Finding lyrics online (optional):** with your own [Spotify81](https://rapidapi.com/airaudoeduardo/api/spotify81) key from
  RapidAPI (Settings → APIs), *Add a song* searches for a title and fills in the words, with the time of each line when the
  service has it. Spotify81 is an unofficial service: lyrics are for your own use, and it can change or stop.
- **Timing, three ways:** *My timing* (play the song once and press a key or pedal at each line), *Steady* (scrolls evenly
  over the song's length) or *By hand*.
- **Setlists:** ordered by dragging, with breaks between sets, a date, a note and the total time.
- **Stage view:** the line to sing is highlighted; tap, space or the pedal starts it. Text size, colours, speed, position,
  chords and mirroring are remembered on each device. The screen stays on where the browser supports it (HTTPS only).
- **Song files:** add your own recording to a song (MP3, M4A, FLAC, OGG or WAV, up to 60 MB). On stage it plays along and the
  lyrics follow it; shift the lyrics when your version starts earlier or later.
- **Chords:** write them in the lyrics (`[Am]word`), or let the browser find them in the song file and correct them by tapping.
  It hears major and minor chords only and gets some wrong. Each instrument reads its own version: guitar (with capo),
  ukulele, piano, bass, trumpet or tenor sax (B♭), alto sax (E♭); *Download chords* gives a text sheet.
- **Without internet:** *Download for the gig* keeps a copy of the setlist on that device, with the song files and chords you choose. It opens without signing in,
  so anyone who can use the device can read it. Offline opening needs HTTPS (the public address), because browsers allow
  service workers only there.
- Shared UI kit, sign-in (own accounts, admin approval, recovery codes, Pocket ID), Settings layout, Public address,
  English (UK) and Portuguese (Portugal), like the other apps of this store.

## Privacy

Your songs never leave the Umbrel. Finding lyrics is off until an admin adds a key, and then sends only what someone
searches for (and the id of the song they pick) to Spotify81 on RapidAPI. Song files you add stay on the
Umbrel and the devices you download them to, and their chords are found in the browser. See `docs/security/threat-model.md`.

## Run it

- Outside Umbrel: `docker compose -f app/docker-compose.yml up -d`, open http://<host>:8080, create your account.
- Development: `npm ci`, `npm run dev:server` (PORT 8080, DATA_DIR set) and `npm run dev:web`.
- Checks: `npm run typecheck`, `npm test`, `npm run build`.

Data lives in `DATA_DIR` (`mysongs.sqlite`, `secret.key`, `audio/` with the song files); on Umbrel `~/umbrel/app-data/umbrel-apps-mysongs/data`.
