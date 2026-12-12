/**
 * GET /api/stats: statistics over the signed-in person's own flights (flights/stats.ts), optionally for one
 * year and only past or upcoming flights. Read-only, behind the session middleware (app.ts); the query is
 * scoped to the owner [A01-2] and its two parameters are checked against a schema [A05-4].
 */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { HttpError } from "../security/http.js";
import { rateLimit } from "../security/ratelimit.js";
import { computeStats } from "../flights/stats.js";
import type { FlightRow } from "../flights/store.js";

const query = z.object({
  year: z.union([z.literal("all"), z.string().regex(/^\d{4}$/).transform(Number).refine((y) => y >= 1950 && y <= 2100)]).default("all"),
  scope: z.enum(["all", "past", "upcoming"]).default("all"),
}).strict();

export function statsRouter(getDb: () => DB): Router {
  const r = Router();
  // reads up to 2,000 rows per call: plenty for a person, a cap for a script [A06-3]
  const limit = rateLimit("stats", 120, 60_000);
  r.get("/stats", limit, (req, res) => {
    const q = query.safeParse(req.query);
    if (!q.success) throw new HttpError(400, "bad_request", "year must be a year or all, and scope all, past or upcoming.");
    const rows = getDb().prepare("SELECT * FROM flights WHERE owner_id = ?").all(res.locals.userId as string) as unknown as FlightRow[];
    res.json(computeStats(rows, { year: q.data.year === "all" ? null : q.data.year, scope: q.data.scope, now: Date.now() }));
  });
  return r;
}
