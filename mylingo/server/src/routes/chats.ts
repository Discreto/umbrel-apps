/**
 * Conversations, and a person's own roleplays. Everything is loaded with owner_id = the signed-in person: another
 * person's id is "not found" [A01-2]. What needs the AI starts a job and answers at once (jobs.ts).
 */
import express, { Router, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { aiReady, ask, type AiFetch, type Ask } from "../ai.js";
import { queuePosition } from "../ai/queue.js";
import { longFetch } from "../ai/long-fetch.js";
import type { Jobs } from "../jobs.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import type { Level } from "../shared/languages.js";
import { scenarioOf } from "../shared/scenarios.js";
import { manyLines, oneLine } from "../text.js";
import * as tutor from "../tutor.js";
import { idParam, pagination, parseBody } from "../validation.js";
import { profileOf, recordActivity } from "./me.js";

const MAX_CHATS = 1000, MAX_MESSAGES = 200, MAX_SCENARIOS = 100;
/** 60 seconds of 16 kHz, 16-bit mono, and its header. */
export const MAX_WAV = 60 * 32_000 + 1024;

interface ChatRow { id: string; owner_id: string; target: string; level: Level; scenario: string; title: string; situation: string; ai_role: string; goals: string; goals_done: string; feedback: string | null; created_at: number; updated_at: number }
interface MessageRow { id: string; chat_id: string; position: number; who: "me" | "ai"; text: string; translation: string | null; translation_lang: string | null; correction: string | null; created_at: number }
interface ScenarioRow { id: string; title: string; situation: string; ai_role: string; goals: string }

const startSchema = z.object({ scenario: z.string().regex(/^(?:free|[a-z]{2,20}|[0-9a-f-]{36})$/) }).strict();
const textSchema = z.object({ text: manyLines(1000).refine((s) => s.length > 0, "Write something first.") }).strict();
const wordSchema = z.object({ message: z.uuid(), word: oneLine(60).refine((s) => /\p{L}/u.test(s), "Choose a word.") }).strict();
const scenarioSchema = z.object({ title: oneLine(80).refine((s) => !!s, "Enter a title."), situation: manyLines(500).refine((s) => !!s, "Describe the situation."), aiRole: oneLine(200).refine((s) => !!s, "Say who the AI plays."), goals: z.array(oneLine(120)).max(5).transform((g) => g.filter(Boolean)) }).strict();

const FREE = { title: "Free conversation", situation: "A relaxed chat about anything you like.", ai: "a friendly acquaintance who is curious about the learner; pick an everyday subject, or one the learner cares about" };

/** The recording's sound data checked by its header: PCM, one channel, 16 kHz, 16 bits [A05-6]. */
export function checkWav(b: unknown): Buffer {
  if (!Buffer.isBuffer(b) || b.length < 44 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 16) !== "WAVEfmt " || b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== 16_000 || b.readUInt16LE(34) !== 16 || b.toString("latin1", 36, 40) !== "data" || b.readUInt32LE(40) !== b.length - 44)
    throw new HttpError(400, "bad_request", "This recording can't be used. Try again.");
  if (b.length < 44 + 6400) throw new HttpError(400, "bad_request", "That was too short. Press the microphone, speak, then press it again.");
  return b;
}

export function chatRows(db: DB, id: string): MessageRow[] { return db.prepare("SELECT * FROM messages WHERE chat_id = ? ORDER BY position").all(id) as unknown as MessageRow[]; }
const messageView = (m: MessageRow) => ({ id: m.id, who: m.who, text: m.text, translation: m.translation, correction: m.correction ? (JSON.parse(m.correction) as tutor.Correction) : null, at: m.created_at });
const summary = (c: ChatRow) => ({ id: c.id, target: c.target, level: c.level, scenario: c.scenario, title: c.title, situation: c.situation, goals: JSON.parse(c.goals) as string[], goalsDone: JSON.parse(c.goals_done) as number[], finished: !!c.feedback, createdAt: c.created_at, updatedAt: c.updated_at });
export const chatView = (db: DB, c: ChatRow) => ({ ...summary(c), feedback: c.feedback ? (JSON.parse(c.feedback) as tutor.Feedback) : null, messages: chatRows(db, c.id).map(messageView) });

export function chatsRouter(getDb: () => DB, settingsKey: Buffer, jobs: Jobs, fetcher: AiFetch = longFetch): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const find = (db: DB, owner: string, id: string) => db.prepare("SELECT * FROM chats WHERE id = ? AND owner_id = ?").get(id, owner) as unknown as ChatRow | undefined;
  const load = (db: DB, res: Response, id: string): ChatRow => { const c = find(db, me(res), id); if (!c) throw notFound(); return c; };
  const open = (db: DB, res: Response, id: string) => { const c = load(db, res, id); if (c.feedback) throw new HttpError(409, "finished", "This conversation is finished. Start a new one to go on."); return c; };
  const settingOf = (db: DB, c: ChatRow): tutor.Setting => {
    const p = profileOf(db, c.owner_id);
    return { target: c.target, level: c.level, explain: p.explain, about: p.about, aiRole: c.ai_role, situation: c.situation, goals: JSON.parse(c.goals) as string[] };
  };
  const needAi = () => { if (!aiReady(getDb(), settingsKey).ready) throw new HttpError(409, "ai_off", "The AI isn't set up yet. An admin can choose one in Settings → AI."); };
  const run = (kind: string, a: Ask, ticket: string) => ask(getDb(), settingsKey, { ...a, ticket }, kind, fetcher);
  const empty = () => new HttpError(502, "ai_error", "The AI's answer couldn't be read. Try again.");
  const page = (db: DB, c: ChatRow) => { const j = jobs.running(c.owner_id, c.id); return { chat: chatView(db, c), job: j ? jobs.view(j) : null }; };

  /** The AI's turn: the first line, or the check of the person's last line and the answer to it. */
  const turn = (c: ChatRow) => jobs.start(c.owner_id, c.id, c.updated_at === c.created_at ? "opening" : "reply", async (ticket) => {
    const lines = chatRows(getDb(), c.id), last = lines.at(-1);
    const goals = (JSON.parse(c.goals) as string[]).length;
    const answer = last
      ? tutor.readReply(await run("reply", tutor.replyAsk(settingOf(getDb(), c), lines), ticket), last.text, goals)
      : { reply: tutor.readReply(await run("opening", tutor.openingAsk(settingOf(getDb(), c)), ticket), "", 0).reply, correction: null, goalsDone: [] };
    if (!answer.reply) throw empty();
    const db = getDb();
    tx(db, () => {
      const now = find(db, c.owner_id, c.id);
      if (!now) return; // deleted meanwhile
      if (last && answer.correction) db.prepare("UPDATE messages SET correction = ? WHERE id = ?").run(JSON.stringify(answer.correction), last.id);
      db.prepare("INSERT INTO messages (id, chat_id, position, who, text, created_at) VALUES (?, ?, ?, 'ai', ?, ?)").run(newId(), c.id, lines.length, answer.reply, Date.now());
      const done = [...new Set([...(JSON.parse(now.goals_done) as number[]), ...answer.goalsDone])].sort((a, b) => a - b);
      db.prepare("UPDATE chats SET goals_done = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(done), Date.now(), c.id);
    });
    return null;
  });

  r.get("/jobs/:id", async (req, res) => {
    const j = jobs.get(me(res), idParam(req, "id"));
    res.json({ job: { ...jobs.view(j), queue: j.endedAt ? null : await queuePosition(j.ticket, fetcher) } });
  });

  r.get("/chats", (req, res) => {
    const { limit, offset } = pagination(req);
    const rows = getDb().prepare(`SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.who = 'me') AS mine,
      (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND json_extract(m.correction, '$.ok') = 0) AS mistakes
      FROM chats c WHERE c.owner_id = ? ORDER BY c.updated_at DESC, c.id LIMIT ? OFFSET ?`).all(me(res), limit, offset) as unknown as (ChatRow & { mine: number; mistakes: number })[];
    res.json({ chats: rows.map((c) => ({ ...summary(c), mine: c.mine, mistakes: c.mistakes })) });
  });

  r.post("/chats", (req, res) => {
    const db = getDb(), owner = me(res), { scenario } = parseBody(startSchema, req.body);
    const fixed = scenarioOf(scenario);
    const own = fixed || scenario === "free" ? undefined : (db.prepare("SELECT * FROM scenarios WHERE id = ? AND owner_id = ?").get(scenario, owner) as unknown as ScenarioRow | undefined);
    if (!fixed && !own && scenario !== "free") throw notFound();
    needAi();
    if ((db.prepare("SELECT COUNT(*) AS n FROM chats WHERE owner_id = ?").get(owner) as { n: number }).n >= MAX_CHATS) throw new HttpError(409, "full", "You have 1,000 conversations. Delete some old ones first.");
    const id = newId();
    jobs.check(owner, id);
    const p = profileOf(db, owner), now = Date.now();
    const s = own ? { title: own.title, situation: own.situation, ai: own.ai_role, goals: own.goals } : { ...(fixed ?? FREE), goals: JSON.stringify(fixed?.goals ?? []) };
    db.prepare("INSERT INTO chats (id, owner_id, target, level, scenario, title, situation, ai_role, goals, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, owner, p.target, p.level, own ? "own" : scenario, s.title, s.situation, s.ai, s.goals, now, now);
    const c = load(db, res, id);
    turn(c);
    res.status(201).json(page(db, c));
  });

  r.get("/chats/:id", (req, res) => { const db = getDb(); res.json(page(db, load(db, res, idParam(req, "id")))); });

  r.post("/chats/:id/messages", (req, res) => {
    const db = getDb(), c = open(db, res, idParam(req, "id")), b = parseBody(textSchema, req.body);
    needAi();
    const lines = chatRows(db, c.id);
    if (lines.at(-1)?.who !== "ai") throw new HttpError(409, "not_your_turn", "Wait for the answer to your last message, or ask for it again.");
    if (lines.length >= MAX_MESSAGES) throw new HttpError(409, "full", "This conversation is long enough. Finish it to see how it went.");
    jobs.check(c.owner_id, c.id);
    tx(db, () => {
      db.prepare("INSERT INTO messages (id, chat_id, position, who, text, created_at) VALUES (?, ?, ?, 'me', ?, ?)").run(newId(), c.id, lines.length, b.text, Date.now());
      db.prepare("UPDATE chats SET updated_at = ? WHERE id = ?").run(Date.now(), c.id);
      recordActivity(db, c.owner_id, "messages");
    });
    const now = load(db, res, c.id);
    turn(now);
    res.status(202).json(page(db, now));
  });

  // the AI failed or the app restarted: ask again for the line that is missing
  r.post("/chats/:id/retry", (req, res) => {
    const db = getDb(), c = open(db, res, idParam(req, "id"));
    needAi();
    if (chatRows(db, c.id).at(-1)?.who === "ai") throw new HttpError(409, "not_needed", "The AI has already answered.");
    jobs.check(c.owner_id, c.id);
    turn(c);
    res.status(202).json(page(db, c));
  });

  r.post("/chats/:id/messages/:message/translate", (req, res) => {
    const db = getDb(), c = load(db, res, idParam(req, "id")), id = idParam(req, "message");
    const m = chatRows(db, c.id).find((x) => x.id === id);
    if (!m) throw notFound();
    const s = settingOf(db, c);
    if (m.translation && m.translation_lang === s.explain) { res.json({ translation: m.translation, job: null }); return; }
    needAi();
    jobs.check(c.owner_id, `translate:${id}`);
    const j = jobs.start(c.owner_id, `translate:${id}`, "translate", async (ticket) => {
      const translation = tutor.readTranslation(await run("translate", tutor.translateAsk(s, m.text), ticket));
      if (!translation) throw empty();
      getDb().prepare("UPDATE messages SET translation = ?, translation_lang = ? WHERE id = ?").run(translation, s.explain, id);
      return { translation };
    });
    res.status(202).json({ translation: null, job: jobs.view(j) });
  });

  r.post("/chats/:id/help", (req, res) => {
    const db = getDb(), c = open(db, res, idParam(req, "id"));
    needAi();
    jobs.check(c.owner_id, `help:${c.id}`);
    const j = jobs.start(c.owner_id, `help:${c.id}`, "help", async (ticket) => {
      const lines = tutor.readHelp(await run("help", tutor.helpAsk(settingOf(getDb(), c), chatRows(getDb(), c.id)), ticket));
      if (!lines.length) throw empty();
      return { lines };
    });
    res.status(202).json({ job: jobs.view(j) });
  });

  r.post("/chats/:id/word", (req, res) => {
    const db = getDb(), c = load(db, res, idParam(req, "id")), b = parseBody(wordSchema, req.body);
    const m = chatRows(db, c.id).find((x) => x.id === b.message);
    if (!m) throw notFound();
    needAi();
    jobs.check(c.owner_id, `word:${c.id}`);
    const j = jobs.start(c.owner_id, `word:${c.id}`, "word", async (ticket) => {
      const w = tutor.readWord(await run("word", tutor.wordAsk(settingOf(getDb(), c), b.word, m.text), ticket));
      if (!w.word || !w.meaning) throw empty();
      return w;
    });
    res.status(202).json({ job: jobs.view(j) });
  });

  // a recording, for the AI that can listen (Gemini): kept in memory for this call only
  r.post("/chats/:id/listen", express.raw({ type: "audio/wav", limit: MAX_WAV }), (req, res) => {
    const db = getDb(), c = open(db, res, idParam(req, "id")), wav = checkWav(req.body);
    if (!aiReady(db, settingsKey).listens) throw new HttpError(409, "cannot_listen", "Only Gemini can listen to recordings.");
    jobs.check(c.owner_id, `listen:${c.id}`);
    const j = jobs.start(c.owner_id, `listen:${c.id}`, "listen", async (ticket) => {
      const heard = tutor.readListen(await run("listen", tutor.listenAsk(settingOf(getDb(), c), wav), ticket));
      if (!heard.text) throw new HttpError(422, "nothing_heard", "I didn't hear anything. Try again, a little closer to the microphone.");
      return heard;
    });
    res.status(202).json({ job: jobs.view(j) });
  });

  r.post("/chats/:id/finish", (req, res) => {
    const db = getDb(), c = open(db, res, idParam(req, "id")), lines = chatRows(db, c.id);
    needAi();
    if (!lines.some((l) => l.who === "me")) throw new HttpError(409, "nothing_said", "Say something first, then finish.");
    jobs.check(c.owner_id, c.id);
    jobs.start(c.owner_id, c.id, "feedback", async (ticket) => {
      const f = tutor.readFeedback(await run("feedback", tutor.feedbackAsk(settingOf(getDb(), c), lines), ticket), c.level);
      if (!f.summary) throw empty();
      getDb().prepare("UPDATE chats SET feedback = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(f), Date.now(), c.id);
      return null;
    });
    res.status(202).json(page(db, c));
  });

  r.delete("/chats/:id", (req, res) => {
    const db = getDb(), c = load(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM chats WHERE id = ? AND owner_id = ?").run(c.id, c.owner_id);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "conversation" });
    res.json({ ok: true });
  });

  // ---- own roleplays
  const own = (s: ScenarioRow) => ({ id: s.id, title: s.title, situation: s.situation, aiRole: s.ai_role, goals: JSON.parse(s.goals) as string[] });
  const loadOwn = (db: DB, res: Response, id: string) => { const s = db.prepare("SELECT * FROM scenarios WHERE id = ? AND owner_id = ?").get(id, me(res)) as unknown as ScenarioRow | undefined; if (!s) throw notFound(); return s; };
  r.get("/scenarios", (_req, res) => { res.json({ scenarios: (getDb().prepare("SELECT * FROM scenarios WHERE owner_id = ? ORDER BY created_at DESC, id").all(me(res)) as unknown as ScenarioRow[]).map(own) }); });
  r.post("/scenarios", (req, res) => {
    const db = getDb(), b = parseBody(scenarioSchema, req.body), id = newId();
    if ((db.prepare("SELECT COUNT(*) AS n FROM scenarios WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_SCENARIOS) throw new HttpError(409, "full", "You have 100 roleplays of your own. Delete one first.");
    db.prepare("INSERT INTO scenarios (id, owner_id, title, situation, ai_role, goals, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, me(res), b.title, b.situation, b.aiRole, JSON.stringify(b.goals), Date.now());
    res.status(201).json({ scenario: own(loadOwn(db, res, id)) });
  });
  r.put("/scenarios/:id", (req, res) => {
    const db = getDb(), s = loadOwn(db, res, idParam(req, "id")), b = parseBody(scenarioSchema, req.body);
    db.prepare("UPDATE scenarios SET title = ?, situation = ?, ai_role = ?, goals = ? WHERE id = ? AND owner_id = ?").run(b.title, b.situation, b.aiRole, JSON.stringify(b.goals), s.id, me(res));
    res.json({ scenario: own(loadOwn(db, res, s.id)) });
  });
  r.delete("/scenarios/:id", (req, res) => {
    const db = getDb(), s = loadOwn(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM scenarios WHERE id = ? AND owner_id = ?").run(s.id, me(res));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "roleplay" });
    res.json({ ok: true });
  });
  return r;
}
