/** How someone practises (language, level, daily goal) and how it is going: streak, goal, totals, milestones. */
import { Router, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { aiReady } from "../ai.js";
import { EXPLAIN, LANGUAGE_IDS, LEVELS, type Explain, type Level } from "../shared/languages.js";
import { manyLines } from "../text.js";
import { parseBody } from "../validation.js";

export interface Profile { target: string; level: Level; explain: Explain; dailyGoal: number; about: string; tz: string }
const isZone = (tz: string) => { try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; } catch { return false; } };
const profileSchema = z.object({
  target: z.enum(LANGUAGE_IDS as [string, ...string[]]), level: z.enum(LEVELS), explain: z.enum(EXPLAIN),
  dailyGoal: z.number().int().min(1).max(100), about: manyLines(500), tz: z.string().max(60).refine(isZone, "That isn't a time zone."),
}).strict();

/** null until the person has chosen (the page then asks). */
export function savedProfile(db: DB, userId: string): Profile | null {
  const r = db.prepare("SELECT * FROM profiles WHERE user_id = ?").get(userId) as { target: string; level: Level; explain: Explain; daily_goal: number; about: string; tz: string } | undefined;
  return r ? { target: r.target, level: r.level, explain: r.explain, dailyGoal: r.daily_goal, about: r.about, tz: r.tz } : null;
}
export const profileOf = (db: DB, userId: string): Profile => savedProfile(db, userId) ?? { target: "nl", level: "A2", explain: "en-GB", dailyGoal: 10, about: "", tz: "UTC" };

/** The person's own calendar day, YYYY-MM-DD. */
export const dayIn = (tz: string, at = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function recordActivity(db: DB, userId: string, what: "messages" | "reviews"): void {
  const m = what === "messages" ? 1 : 0;
  db.prepare("INSERT INTO activity (owner_id, day, messages, reviews) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, day) DO UPDATE SET messages = messages + excluded.messages, reviews = reviews + excluded.reviews")
    .run(userId, dayIn(profileOf(db, userId).tz), m, 1 - m);
}

/** Days in a row with practice, up to today; today doesn't break it until it is over. */
export function streaks(days: string[], today: string): { now: number; best: number } {
  const set = new Set(days);
  let now = 0;
  for (let d = set.has(today) ? today : shift(today, -1); set.has(d); d = shift(d, -1)) now++;
  let best = 0;
  for (const d of set) if (!set.has(shift(d, -1))) { let n = 1; while (set.has(shift(d, n))) n++; best = Math.max(best, n); }
  return { now, best };
}

export function meRouter(getDb: () => DB, settingsKey: Buffer): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const summary = (db: DB, id: string) => {
    const p = profileOf(db, id), today = dayIn(p.tz);
    const rows = db.prepare("SELECT day, messages, reviews FROM activity WHERE owner_id = ? ORDER BY day").all(id) as { day: string; messages: number; reviews: number }[];
    const byDay = new Map(rows.map((d) => [d.day, d]));
    const due = (db.prepare("SELECT COUNT(*) AS n FROM words WHERE owner_id = ? AND target = ? AND due_at <= ?").get(id, p.target, Date.now()) as { n: number }).n;
    return { p, today, rows, byDay, due, streak: streaks(rows.map((d) => d.day), today) };
  };

  r.get("/me", (_req, res) => {
    const db = getDb(), s = summary(db, me(res));
    res.json({ profile: savedProfile(db, me(res)), ai: aiReady(db, settingsKey), streak: s.streak.now, today: s.byDay.get(s.today)?.messages ?? 0, due: s.due });
  });
  r.put("/me", (req, res) => {
    const db = getDb(), b = parseBody(profileSchema, req.body);
    db.prepare(`INSERT INTO profiles (user_id, target, level, explain, daily_goal, about, tz) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET target = excluded.target, level = excluded.level, explain = excluded.explain, daily_goal = excluded.daily_goal, about = excluded.about, tz = excluded.tz`)
      .run(me(res), b.target, b.level, b.explain, b.dailyGoal, b.about, b.tz);
    res.json({ profile: savedProfile(db, me(res)) });
  });

  r.get("/progress", (_req, res) => {
    const db = getDb(), id = me(res), s = summary(db, id);
    const one = (sql: string) => (db.prepare(sql).get(id) as { n: number }).n;
    const talks = one("SELECT COUNT(*) AS n FROM chats c WHERE c.owner_id = ? AND EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.who = 'me')");
    const complete = one("SELECT COUNT(*) AS n FROM chats WHERE owner_id = ? AND goals <> '[]' AND json_array_length(goals_done) = json_array_length(goals)");
    const checked = one("SELECT COUNT(*) AS n FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.owner_id = ? AND m.correction IS NOT NULL");
    const right = one("SELECT COUNT(*) AS n FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.owner_id = ? AND json_extract(m.correction, '$.ok') = 1");
    const messages = s.rows.reduce((n, d) => n + d.messages, 0);
    const words = one("SELECT COUNT(*) AS n FROM words WHERE owner_id = ?"), known = one("SELECT COUNT(*) AS n FROM words WHERE owner_id = ? AND box >= 4");
    const last = db.prepare("SELECT id, title, target, scenario, feedback, updated_at FROM chats WHERE owner_id = ? AND feedback IS NOT NULL ORDER BY updated_at DESC LIMIT 3").all(id) as { id: string; title: string; target: string; scenario: string; feedback: string; updated_at: number }[];
    res.json({
      streak: s.streak.now, best: s.streak.best, dailyGoal: s.p.dailyGoal, today: s.byDay.get(s.today)?.messages ?? 0,
      days: Array.from({ length: 14 }, (_, i) => { const day = shift(s.today, i - 13); return { day, messages: s.byDay.get(day)?.messages ?? 0 }; }),
      totals: { talks, messages, checked, right, words, known },
      milestones: ([["talks", talks, [1, 10, 50, 100]], ["complete", complete, [1, 5, 18]], ["streak", s.streak.best, [3, 7, 30, 100]], ["messages", messages, [50, 250, 1000]], ["known", known, [10, 50, 200]]] as const)
        .flatMap(([kind, have, steps]) => steps.map((goal) => ({ kind, goal, have: Math.min(have, goal) }))),
      feedback: last.map((c) => ({ id: c.id, title: c.title, target: c.target, own: c.scenario === "own", at: c.updated_at, ...(JSON.parse(c.feedback) as object) })),
    });
  });
  return r;
}
