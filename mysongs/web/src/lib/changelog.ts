/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.3.0", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Settings → APIs can check whether your RapidAPI key works for this app's service.",
      "Without MyKeys, you add keys here as before.",
    ],
  },
  {
    version: "1.2.1", date: "2027-01-01", title: "Your songs with their sound and chords",
    summary: "Your own recordings on stage, chords for each instrument, and both offline.",
    items: [
      "Add your own recording to a song, like an MP3 you bought. It plays on stage while the lyrics follow it.",
      "Have the chords of a song file found and written over the lyrics, then correct them by tapping.",
      "See the chords for guitar (with a capo), ukulele, piano, bass, trumpet or saxophone, with how to play them, and download them as a text file.",
      "Skip to the next song with a button on the stage, without opening the menu.",
      "Choose what a download keeps on the device: the lyrics with the song files, the chords for your instruments, or everything.",
    ],
  },
  {
    version: "1.1.0", date: "2027-01-01", title: "Your songs on stage",
    summary: "Your lyrics, your setlists, and a teleprompter that follows the song.",
    items: [
      "Add songs by pasting their lyrics or importing text, LRC and ChordPro files.",
      "Find a song's lyrics online, often with the time of each line, with your own Spotify81 key from RapidAPI (Settings → APIs).",
      "Teach a song's timing once by tapping as each line starts. On stage the lyrics follow by themselves and count down the breaks.",
      "Put songs in setlists by dragging them into order, with breaks and the total time.",
      "On stage: tap or press a Bluetooth pedal for the next line, hold to pause, and choose the text size and colours.",
      "Download a setlist to sing without internet.",
      "Keep all your songs and setlists on a device at once in Settings → General → Without internet. New ones are added by themselves, and each song opens without a connection too.",
      "Offline with nothing downloaded, MySongs now says how to keep a setlist on the device.",
    ],
  },
];
export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mysongs-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
