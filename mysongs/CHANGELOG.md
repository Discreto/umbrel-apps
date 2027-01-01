# Changelog

## 1.3.1 (2027-01-01)

- Stage: a next-song button beside ⋯ when a setlist has more to come. Web app only.

## 1.3.0 (2027-01-01)

- Keys can come from the app MyKeys: `server/src/mykeys/` asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409). Without MyKeys nothing changes.
- Check the key (admins): one request shows whether the RapidAPI key works for this app's service.

## 1.2.0 (2027-01-01)

- Song files: one sound file per song (MP3, M4A, FLAC, OGG, WAV, 60 MB each, 4 GB per person), kept in `data/audio` and backed up with the app. It plays on the song page and on stage, where it is the clock the lyrics follow; the lyrics can be shifted against it. New routes `PUT/GET/DELETE /api/songs/:id/audio` and `PUT …/audio/offset`; database migration 2 adds columns only.
- Chords found from the song file, in the browser (nothing is sent anywhere, no new dependency): major and minor chords, placed over the taught lines and in rows where nobody sings, then corrected by tapping.
- Chords per instrument: guitar with capo, ukulele, piano, bass, B♭ and E♭ instruments, with shapes or notes, and a text sheet to download.
- Chords on a line of their own with no words under them are now kept and shown.
- Downloads and "keep everything" take along what is chosen: song files, chords for some instruments, or everything. IndexedDB version 3.

## 1.1.0 (2027-01-01)

- Settings → General → Without internet: keep all songs and setlists on the device. New and changed ones are added at each start and after changes; every song opens on its own offline, with a search. Web app only: no server, API or data change.

## 1.0.1 (2027-01-01)

- The "Can't reach MySongs" page says how to download a setlist when the device is offline with none on it.

## 1.0.0

- Songs: paste the words or import text, LRC and ChordPro files; key, tempo, length and a note.
- Find lyrics online with your own Spotify81 key (RapidAPI), with each line's time when available; silences become breaks.
- Teach the timing by pressing a key or pedal at each line, with a song file from the device (never uploaded) or a stopwatch.
- Setlists: drag to order, breaks between sets, total time.
- Stage view: follows the taught timing, scrolls steadily or moves on by hand; countdown for breaks; pedal, keyboard and touch.
- Setlists can be downloaded to a device and opened without internet and without signing in.
- The shared UI kit and sign-in of the other apps; English (UK) and Portuguese (Portugal).
