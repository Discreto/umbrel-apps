/**
 * Expenses of a trip, or of one flight or booking in it. Behind the session and CSRF middleware (app.ts); every
 * query is scoped to the signed-in person, so anyone else's is a 404 [A01-2]. Threat note:
 * docs/security/threat-model.md, "Expenses (2.1.0)".
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { expenseCount, expenseSchema, expenseView, insertExpense, lastCurrency, MAX_EXPENSES, type ExpenseRow } from "../expenses/store.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { idParam, parseBody } from "../validation.js";

export function expensesRouter(getDb: () => DB): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string) => {
    const e = db.prepare("SELECT * FROM expenses WHERE id = ? AND owner_id = ?").get(id, me(res)) as ExpenseRow | undefined;
    if (!e) throw notFound();
    return e;
  };
  /** The trip, flight and booking columns for what an expense is for, all the person's own. */
  const target = (db: DB, res: Response, on: { type: "trip" | "flight" | "booking"; id: string }) => {
    const sql = { trip: "SELECT id AS trip_id FROM trips WHERE id = ? AND owner_id = ?", flight: "SELECT trip_id FROM flights WHERE id = ? AND owner_id = ?", booking: "SELECT trip_id FROM bookings WHERE id = ? AND owner_id = ?" }[on.type];
    const row = db.prepare(sql).get(on.id, me(res)) as { trip_id: string | null } | undefined;
    if (!row?.trip_id) throw notFound();
    return { trip_id: row.trip_id, flight_id: on.type === "flight" ? on.id : null, booking_id: on.type === "booking" ? on.id : null };
  };

  r.post("/expenses", (req, res) => {
    const db = getDb();
    const b = parseBody(expenseSchema, req.body);
    const to = target(db, res, b.on);
    if (expenseCount(db, me(res)) >= MAX_EXPENSES) throw new HttpError(409, "too_many", "That's the most expenses this app keeps. Delete old ones first.");
    const id = insertExpense(db, { owner_id: me(res), ...to, category: b.category, description: b.description, amount: b.amount, currency: b.currency, spent_on: b.date, note: b.note, source: "manual", needs_confirm: 0, email_import_id: null });
    logSecurityEvent(db, "expense_added", ctx(req, res), { expenseId: id, category: b.category });
    res.status(201).json({ expense: expenseView(load(db, res, id)) });
  });

  /** Everything the form has; saving it also confirms an amount read from an e-mail. */
  r.put("/expenses/:id", (req, res) => {
    const db = getDb();
    const e = load(db, res, idParam(req, "id"));
    const b = parseBody(expenseSchema, req.body);
    const to = target(db, res, b.on);
    db.prepare("UPDATE expenses SET trip_id = ?, flight_id = ?, booking_id = ?, category = ?, description = ?, amount = ?, currency = ?, spent_on = ?, note = ?, needs_confirm = 0, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(to.trip_id, to.flight_id, to.booking_id, b.category, b.description, b.amount, b.currency, b.date, b.note, Date.now(), e.id, me(res));
    logSecurityEvent(db, "expense_edited", ctx(req, res), { expenseId: e.id });
    res.json({ expense: expenseView(load(db, res, e.id)) });
  });

  /** "Amount is right" for one read from an e-mail. */
  r.patch("/expenses/:id", (req, res) => {
    const db = getDb();
    const e = load(db, res, idParam(req, "id"));
    parseBody(z.object({ confirmed: z.literal(true) }).strict(), req.body);
    db.prepare("UPDATE expenses SET needs_confirm = 0, updated_at = ? WHERE id = ? AND owner_id = ?").run(Date.now(), e.id, me(res));
    res.json({ expense: expenseView(load(db, res, e.id)) });
  });

  r.delete("/expenses/:id", (req, res) => {
    const db = getDb();
    const e = load(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM expenses WHERE id = ? AND owner_id = ?").run(e.id, me(res));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "expense", expenseId: e.id });
    res.json({ ok: true });
  });

  /** A flight's or booking's expenses, and the one read from its e-mail (which covers the whole reservation). */
  const forItem = (table: "flights" | "bookings", column: "flight_id" | "booking_id") => (req: Request, res: Response) => {
    const db = getDb();
    const item = db.prepare(`SELECT id, email_import_id FROM ${table} WHERE id = ? AND owner_id = ?`).get(idParam(req, "id"), me(res)) as { id: string; email_import_id: string | null } | undefined;
    if (!item) throw notFound();
    const list = db.prepare(`SELECT * FROM expenses WHERE owner_id = ? AND (${column} = ? OR (source = 'email' AND email_import_id = ?)) ORDER BY spent_on, created_at, rowid`).all(me(res), item.id, item.email_import_id) as unknown as ExpenseRow[];
    res.json({ expenses: list.map(expenseView), currency: lastCurrency(db, me(res)) });
  };
  r.get("/flights/:id/expenses", forItem("flights", "flight_id"));
  r.get("/bookings/:id/expenses", forItem("bookings", "booking_id"));

  return r;
}
