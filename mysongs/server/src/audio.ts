/**
 * The song files people add to their songs: one per song, kept as they are in data/audio under a random name that
 * never comes from the person [A01-6, A05-6]. An upload is written to disk as it comes in, so a large file never
 * sits in memory; it counts only once it is complete, has the right size and starts like a sound file.
 */
import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import type { DB } from "./db.js";
import { newId } from "./security/crypto.js";
import { HttpError } from "./security/http.js";

export const MAX_AUDIO = 60 * 1024 * 1024;
/** Per person, all their songs together. */
export const MAX_AUDIO_TOTAL = 4 * 1024 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const tooLarge = () => new HttpError(413, "too_large", "A song file can be at most 60 MB.");

/** What the first bytes say it is; null for anything else. What the browser claims isn't looked at. */
export function audioType(b: Buffer): string | null {
  const s = (from: number, to: number) => b.toString("latin1", from, to);
  if (b.length < 12) return null;
  if (s(0, 3) === "ID3") return "audio/mpeg";
  if (s(0, 4) === "fLaC") return "audio/flac";
  if (s(0, 4) === "OggS") return "audio/ogg";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WAVE") return "audio/wav";
  if (s(4, 8) === "ftyp" && /^(M4A |M4B |mp4|isom|iso\d|dash|avc1|MSNV)/.test(s(8, 12))) return "audio/mp4";
  // ADTS (AAC) has layer 00, MPEG audio has one of the others; both start with eleven or twelve set bits
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return "audio/aac";
  const layer = b[1]! & 0x06; // 2 = layer III (MP3), 4 = layer II
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x18) !== 0x08 && (layer === 2 || layer === 4) && (b[2]! & 0xf0) !== 0xf0) return "audio/mpeg";
  return null;
}

export interface AudioStore {
  save(body: Readable, limit: number): Promise<{ id: string; mime: string; bytes: number }>;
  path(id: string): string;
  remove(id: string | null): void;
  /** Removes files no song has any more (a deleted person, an interrupted upload). */
  sweep(db: DB, olderThanMs?: number): number;
}

export function makeAudioStore(dataDir: string): AudioStore {
  const dir = path.join(dataDir, "audio");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = (id: string) => { if (!ID.test(id)) throw new Error("bad audio id"); return path.join(dir, id); };
  const drop = (file: string) => fs.rmSync(file, { force: true });
  return {
    path: at,
    remove(id) { if (id) drop(at(id)); },
    async save(body, limit) {
      const id = newId(), part = `${at(id)}.part`;
      let bytes = 0, head = Buffer.alloc(0), mime: string | null = null;
      const bad = () => new HttpError(415, "bad_file", "That isn't a sound file this app can play. Use MP3, M4A, FLAC, OGG or WAV.");
      const out = await fs.promises.open(part, "wx", 0o600);
      try {
        // the request stays open after a refusal, so the answer still reaches the browser
        for await (const chunk of body.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
          bytes += chunk.length;
          if (bytes > limit) throw tooLarge();
          if (mime === null) {
            head = Buffer.concat([head, chunk.subarray(0, 64)]);
            if (head.length >= 12) { mime = audioType(head); if (mime === null) throw bad(); }
          }
          await out.writeFile(chunk);
        }
        if (mime === null) throw bad();
        await out.sync();
        await out.close();
        fs.renameSync(part, at(id));
        return { id, mime, bytes };
      } catch (e) {
        await out.close().catch(() => undefined);
        drop(part);
        if (e instanceof HttpError) throw e;
        const code = (e as NodeJS.ErrnoException).code;
        if (code === "ENOSPC" || code === "EDQUOT") throw new HttpError(507, "disk_full", "There's no room left on your Umbrel for this file.");
        if (code === "ERR_STREAM_PREMATURE_CLOSE" || code === "ECONNRESET") throw new HttpError(400, "interrupted", "The upload was interrupted. Try again.");
        throw e;
      }
    },
    sweep(db, olderThanMs = 3600_000) {
      const used = new Set((db.prepare("SELECT audio_id FROM songs WHERE audio_id IS NOT NULL").all() as { audio_id: string }[]).map((r) => r.audio_id));
      let n = 0;
      for (const name of fs.readdirSync(dir)) {
        if (used.has(name)) continue;
        const file = path.join(dir, name);
        // an upload that is still coming in, or was saved a moment ago, isn't an orphan
        if (Date.now() - fs.statSync(file).mtimeMs < olderThanMs) continue;
        drop(file); n++;
      }
      return n;
    },
  };
}
