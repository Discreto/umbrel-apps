import { api } from "./api";
import type { Mode } from "./timing";

export interface SongSummary { id: string; title: string; artist: string; key: string; bpm: number | null; tags: string[]; mode: Mode; lpm: number | null; durationMs: number | null; lines: number; timed: boolean; updatedAt: number }
export interface Song extends SongSummary { lyrics: string; note: string; timings: (number | null)[] }
export type SongInput = Pick<Song, "title" | "artist" | "lyrics" | "key" | "bpm" | "note" | "tags" | "mode" | "lpm" | "durationMs">;
export interface SetlistHead { id: string; name: string; date: string | null; note: string; updatedAt: number }
export interface SetlistSummary extends SetlistHead { songs: number; totalMs: number; unknownLength: number }
export type Entry<S> = { song: S; breakMinutes: null } | { song: null; breakMinutes: number };
export interface Setlist extends SetlistHead { items: Entry<SongSummary>[] }
export interface StageSet extends SetlistHead { items: Entry<Song>[] }

const e = encodeURIComponent;
/** Tells the copies kept on this device (lib/downloads.ts) that something changed. */
const changed = <T,>(x: T): T => { window.dispatchEvent(new Event("songs-changed")); return x; };
export const listSongs = () => api<{ songs: SongSummary[] }>("GET", "/api/songs").then((r) => r.songs);
export const getSong = (id: string) => api<{ song: Song; setlists: { id: string; name: string }[] }>("GET", `/api/songs/${e(id)}`);
export const addSong = (s: SongInput & { timings?: (number | null)[] }) => api<{ song: Song }>("POST", "/api/songs", s).then((r) => changed(r.song));
export const saveSong = (id: string, s: SongInput) => api<{ song: Song }>("PUT", `/api/songs/${e(id)}`, s).then((r) => changed(r.song));
export const saveTiming = (id: string, timings: (number | null)[], durationMs: number | null) => api<{ song: Song }>("PUT", `/api/songs/${e(id)}/timing`, { timings, durationMs }).then((r) => changed(r.song));
export const deleteSong = (id: string) => api("DELETE", `/api/songs/${e(id)}`).then(changed);
export const inputOf = (s: Song): SongInput => ({ title: s.title, artist: s.artist, lyrics: s.lyrics, key: s.key, bpm: s.bpm, note: s.note, tags: s.tags, mode: s.mode, lpm: s.lpm, durationMs: s.durationMs });

export const listSetlists = () => api<{ setlists: SetlistSummary[] }>("GET", "/api/setlists").then((r) => r.setlists);
export const getSetlist = (id: string) => api<{ setlist: Setlist }>("GET", `/api/setlists/${e(id)}`).then((r) => r.setlist);
export const getStage = (id: string) => api<{ setlist: StageSet }>("GET", `/api/setlists/${e(id)}/stage`).then((r) => r.setlist);
export type SetlistInput = Pick<SetlistHead, "name" | "date" | "note"> & { items: ({ songId: string } | { breakMinutes: number })[] };
export const addSetlist = (l: SetlistInput) => api<{ setlist: Setlist }>("POST", "/api/setlists", l).then((r) => changed(r.setlist));
export const saveSetlist = (id: string, l: SetlistInput) => api<{ setlist: Setlist }>("PUT", `/api/setlists/${e(id)}`, l).then((r) => changed(r.setlist));
export const deleteSetlist = (id: string) => api("DELETE", `/api/setlists/${e(id)}`).then(changed);
export const itemsInput = (items: Entry<SongSummary>[]): SetlistInput["items"] => items.map((i) => (i.song ? { songId: i.song.id } : { breakMinutes: i.breakMinutes }));

/** Today in this device's time zone, as YYYY-MM-DD. */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
