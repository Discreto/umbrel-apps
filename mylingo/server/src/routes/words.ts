/** Saved words, reviewed at growing intervals: right moves a word up a box, wrong puts it back in the first. */
import { Router, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { HttpError, notFound } from "../security/http.js";
import { LANGUAGE_IDS } from "../shared/languages.js";
import { oneLine } from "../text.js";
import { idParam, parseBody } from "../validation.js";
import { profileOf, recordActivity } from "./me.js";

const MAX_WORDS = 5000, DAY = 86_400_000;
/** After how many days a word in each box comes back. */
export const BOX_DAYS = [0, 1, 3, 7, 16, 35] as const;

export interface WordRow { id: string; target: string; word: string; meaning: string; example: string; box: number; due_at: number; created_at: number }
export const wordView = (w: WordRow) => ({ id: w.id, target: w.target, word: w.word, meaning: w.meaning, example: w.example, box: w.box, dueAt: w.due_at, createdAt: w.created_at });
const fields = { word: oneLine(80).refine((s) => !!s, "Enter a word."), meaning: oneLine(200).refine((s) => !!s, "Enter what it means."), example: oneLine(300).default("") };
const addSchema = z.object({ ...fields, target: z.enum(LANGUAGE_IDS as [string, ...string[]]).optional() }).strict();

export function wordsRouter(getDb: () => DB): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string) => { const w = db.prepare("SELECT * FROM words WHERE id = ? AND owner_id = ?").get(id, me(res)) as unknown as WordRow | undefined; if (!w) throw notFound(); return w; };
  const taken = () => new HttpError(409, "exists", "You have already saved this word.");
  const other = (db: DB, res: Response, target: string, word: string) => (db.prepare("SELECT id FROM words WHERE owner_id = ? AND target = ? AND word = ?").get(me(res), target, word) as { id: string } | undefined)?.id;

  // the words of the language being practised now
  r.get("/words", (_req, res) => {
    const db = getDb();
    res.json({ words: (db.prepare("SELECT * FROM words WHERE owner_id = ? AND target = ? ORDER BY created_at DESC, id").all(me(res), profileOf(db, me(res)).target) as unknown as WordRow[]).map(wordView) });
  });
  r.post("/words", (req, res) => {
    const db = getDb(), b = parseBody(addSchema, req.body), target = b.target ?? profileOf(db, me(res)).target, id = newId(), now = Date.now();
    if (other(db, res, target, b.word)) throw taken();
    if ((db.prepare("SELECT COUNT(*) AS n FROM words WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_WORDS) throw new HttpError(409, "full", "You have 5,000 words. Delete some first.");
    db.prepare("INSERT INTO words (id, owner_id, target, word, meaning, example, box, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)").run(id, me(res), target, b.word, b.meaning, b.example, now, now);
    res.status(201).json({ word: wordView(load(db, res, id)) });
  });
  r.put("/words/:id", (req, res) => {
    const db = getDb(), w = load(db, res, idParam(req, "id")), b = parseBody(z.object(fields).strict(), req.body);
    const o = other(db, res, w.target, b.word);
    if (o && o !== w.id) throw taken();
    db.prepare("UPDATE words SET word = ?, meaning = ?, example = ? WHERE id = ? AND owner_id = ?").run(b.word, b.meaning, b.example, w.id, me(res));
    res.json({ word: wordView(load(db, res, w.id)) });
  });
  r.post("/words/:id/review", (req, res) => {
    const db = getDb(), w = load(db, res, idParam(req, "id")), b = parseBody(z.object({ known: z.boolean() }).strict(), req.body);
    const box = b.known ? Math.min(w.box + 1, BOX_DAYS.length - 1) : 0;
    db.prepare("UPDATE words SET box = ?, due_at = ? WHERE id = ? AND owner_id = ?").run(box, Date.now() + BOX_DAYS[box]! * DAY, w.id, me(res));
    recordActivity(db, me(res), "reviews");
    res.json({ word: wordView(load(db, res, w.id)) });
  });
  r.delete("/words/:id", (req, res) => {
    const db = getDb(), w = load(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM words WHERE id = ? AND owner_id = ?").run(w.id, me(res));
    res.json({ ok: true });
  });
  return r;
}
