/**
 * Trip cover photos: one per trip, kept as `<dataDir>/covers/<random id>` (0600 in a 0700 folder). The id is made
 * here and stored on the trip; nothing from the request is ever part of a path [A01-6]. What a file is comes from its
 * first bytes, on the way in and on the way out [A05-6].
 */
import fs from "node:fs";
import path from "node:path";
import type { Response } from "express";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dir = (dataDir: string) => path.join(dataDir, "covers");
const fileOf = (dataDir: string, id: string) => {
  if (!UUID.test(id)) throw new Error("bad cover id");
  return path.join(dir(dataDir), id);
};

/** image/jpeg, image/png or image/webp by the first bytes, else null. */
export function pictureType(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Answers with a picture, as the type its own bytes say and never anything else: what isn't a JPEG, PNG or WebP is not
 *  sent (false), so no text or markup can leave this way [A05-3]. */
export function sendPicture(res: Response, body: Buffer, keepSeconds: number): boolean {
  const type = pictureType(body);
  if (!type) return false;
  res.setHeader("Content-Type", type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", `private, max-age=${keepSeconds}`);
  res.send(body);
  return true;
}

/** Saves a photo and answers its new id (a temporary file, then a rename: never half a photo) [A10-4]. */
export function saveCover(dataDir: string, body: Buffer): string {
  const id = newId(), file = fileOf(dataDir, id), tmp = `${file}.tmp`;
  fs.mkdirSync(dir(dataDir), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return id;
}

export function readCover(dataDir: string, id: string): Buffer | null {
  try { return fs.readFileSync(fileOf(dataDir, id)); } catch { return null; }
}

export function removeCover(dataDir: string, id: string) {
  if (id) fs.rmSync(fileOf(dataDir, id), { force: true });
}

/** Removes photos no trip points to any more (a deleted trip or person, or a save cut short). */
export function sweepCovers(db: DB, dataDir: string) {
  let names: string[];
  try { names = fs.readdirSync(dir(dataDir)); } catch { return; }
  const keep = new Set((db.prepare("SELECT cover FROM trips WHERE cover <> ''").all() as { cover: string }[]).map((r) => r.cover));
  for (const n of names) if (!keep.has(n)) fs.rmSync(path.join(dir(dataDir), n), { force: true });
}
