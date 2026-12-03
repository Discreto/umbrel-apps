/**
 * Packages: add, list (on the way / archive), details with the timeline, check now, confirm received
 * (moves it to the archive and stops tracking), restore, delete. Every route is behind app auth and
 * CSRF; ids are validated; text is length-capped and stored as data only.
 */
import { Router, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { HttpError, badRequest, ctx, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import type { TrackerFactory } from "../settings.js";
import { cleanNumber, cleanPostcode, guessCarrier, trackingUrl } from "../track/carriers.js";
import { isRefreshing, refreshParcels, type ParcelRow } from "../track/refresh.js";
import { carrierDomain, carrierLogoKey } from "../track/logos.js";
import type { TrackEvent } from "../track/seventeen.js";
import { idParam, parseBody } from "../validation.js";

const text = (max: number) => z.string().trim().max(max).refine((s) => ![...s].some((c) => c < " " || c === "<" || c === ">"), "Use plain text.");
const POSTCODE_RULE = "Enter the country code and postcode, like NL-1234AB or FR-75001, or leave it empty.";
const parcelInput = z.object({
  number: z.string().min(1).max(80),
  carrier: text(60).default(""),
  name: text(80).pipe(z.string().min(1, "Give the package a name.")),
  shop: text(80).default(""),
  postcode: z.string().max(20).default(""),
}).strict();
const parcelUpdate = z.object({ name: text(80).pipe(z.string().min(1)), shop: text(80), postcode: z.string().max(20), carrier: text(60).optional() }).strict();

/** On the way: what you'd look at first. */
export type Group = "today" | "problem" | "waiting" | "transit" | "delivered" | "archived";
export function groupOf(p: Pick<ParcelRow, "status" | "eta_from" | "eta_to" | "received_at">, now = Date.now()): Group {
  if (p.received_at) return "archived";
  if (p.status === "Delivered") return "delivered";
  if (["DeliveryFailure", "Exception", "Expired"].includes(p.status)) return "problem";
  if (p.status === "OutForDelivery" || p.status === "AvailableForPickup") return "today";
  const day = new Date(now).toISOString().slice(0, 10);
  if (p.eta_to && new Date(p.eta_to).toISOString().slice(0, 10) === day) return "today";
  if (p.status === "pending" || p.status === "NotFound" || p.status === "InfoReceived") return "waiting";
  return "transit";
}

function view(p: ParcelRow, now = Date.now()) {
  let events: TrackEvent[] = [];
  try { events = JSON.parse(p.events_json) as TrackEvent[]; } catch { /* shown as no events */ }
  const hint = guessCarrier(p.number);
  const carrier = p.carrier_custom || p.carrier_name || hint.name;
  return {
    id: p.id, number: p.number, name: p.name, shop: p.shop, postcode: cleanPostcode(p.postcode) ?? p.postcode,
    carrier, carrierCustom: p.carrier_custom, trackUrl: trackingUrl(carrier, p.number, p.postcode), logo: carrierLogoKey(carrier), status: p.status, subStatus: p.sub_status, group: groupOf(p, now),
    latest: p.last_event_text || p.last_event_place ? { at: p.last_event_at, text: p.last_event_text, place: p.last_event_place } : null,
    etaFrom: p.eta_from, etaTo: p.eta_to, eventCount: events.length, error: p.last_error, trackNote: p.track_note ?? "",
    createdAt: p.created_at, checkedAt: p.checked_at, deliveredAt: p.delivered_at, receivedAt: p.received_at,
  };
}

export function parcelsRouter(getDb: () => DB, tracker: TrackerFactory, carrierLogo?: (domain: string) => Promise<{ bytes: Uint8Array; type: string } | null>): Router {
  const r = Router();
  const logoLimit = rateLimit("carrier-logo", 300, 60_000);

  /** The carrier's own website icon, by key from the fixed list only (no domain from the request). */
  r.get("/carrier-logo/:key", logoLimit, async (req, res) => {
    const key = String(req.params.key).slice(0, 20);
    const domain = carrierDomain(key); // exact match against the fixed list; anything else is null
    if (!domain) throw notFound();
    const found = carrierLogo ? await carrierLogo(domain) : null;
    if (!found) throw notFound();
    res.set("Cache-Control", "private, max-age=604800");
    res.type(found.type).send(Buffer.from(found.bytes));
  });
  const addLimit = rateLimit("parcel-add", 60, 60 * 60_000);
  const checkLimit = rateLimit("parcel-check", 30, 60 * 60_000);
  /** Everyone has their own packages: every query is scoped to the signed-in person; others' are 404 [A01-2]. */
  const me = (res: Response) => res.locals.userId as string;
  const get = (db: DB, res: Response, id: string) => {
    const p = db.prepare("SELECT * FROM parcels WHERE id = ? AND owner_id = ?").get(id, me(res)) as ParcelRow | undefined;
    if (!p) throw notFound();
    return p;
  };
  /** The tracking service follows a number once for everyone: stop it only when nobody else follows it. */
  const stillFollowed = (db: DB, p: ParcelRow) => !!db.prepare("SELECT 1 FROM parcels WHERE number = ? AND received_at IS NULL AND id <> ?").get(p.number, p.id);

  r.get("/parcels", (req, res) => {
    const db = getDb();
    const archived = req.query.view === "archived";
    const rows = db.prepare(archived
      ? "SELECT * FROM parcels WHERE owner_id = ? AND received_at IS NOT NULL ORDER BY received_at DESC LIMIT 200"
      : "SELECT * FROM parcels WHERE owner_id = ? AND received_at IS NULL ORDER BY COALESCE(last_event_at, created_at) DESC LIMIT 500").all(me(res)) as unknown as ParcelRow[];
    const counts = db.prepare("SELECT SUM(received_at IS NULL) AS active, SUM(received_at IS NOT NULL) AS archived FROM parcels WHERE owner_id = ?").get(me(res)) as { active: number | null; archived: number | null };
    res.json({ parcels: rows.map((p) => view(p)), counts: { active: counts.active ?? 0, archived: counts.archived ?? 0 }, refreshing: isRefreshing() });
  });

  r.post("/parcels", addLimit, async (req, res) => {
    const db = getDb();
    const b = parseBody(parcelInput, req.body);
    const number = cleanNumber(b.number);
    if (!number) throw badRequest("That doesn't look like a tracking number (6-40 letters and digits).");
    const postcode = cleanPostcode(b.postcode);
    if (postcode === null) throw badRequest(POSTCODE_RULE);
    if (db.prepare("SELECT 1 FROM parcels WHERE owner_id = ? AND number = ? AND received_at IS NULL").get(me(res), number)) throw new HttpError(409, "conflict", "You're already following this package.");
    const id = newId(), now = Date.now();
    db.prepare("INSERT INTO parcels (id, owner_id, number, carrier_name, carrier_custom, name, shop, postcode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, me(res), number, guessCarrier(number).name, b.carrier, b.name, b.shop, postcode, now, now);
    logSecurityEvent(db, "parcel_added", ctx(req, res), { parcelId: id });
    // fetch its tracking right away when 17TRACK is set up; the package is saved either way
    let warning = "";
    try {
      const out = await refreshParcels(db, tracker, { ids: [id] });
      warning = out.errors[0] ?? "";
    } catch (e) {
      warning = e instanceof HttpError ? e.message : "The tracking couldn't be fetched yet.";
    }
    res.status(201).json({ parcel: view(get(db, res, id)), warning });
  });

  r.get("/parcels/:id", (req, res) => {
    const p = get(getDb(), res, idParam(req, "id"));
    let events: TrackEvent[] = [];
    try { events = JSON.parse(p.events_json) as TrackEvent[]; } catch { /* none */ }
    res.json({ ...view(p), events });
  });

  r.patch("/parcels/:id", async (req, res) => {
    const db = getDb();
    const p = get(db, res, idParam(req, "id"));
    const b = parseBody(parcelUpdate, req.body);
    const postcode = cleanPostcode(b.postcode);
    if (postcode === null) throw badRequest(POSTCODE_RULE);
    db.prepare("UPDATE parcels SET name = ?, shop = ?, postcode = ?, carrier_custom = ?, updated_at = ? WHERE id = ?").run(b.name, b.shop, postcode, b.carrier ?? p.carrier_custom, Date.now(), p.id);
    // the postcode only reaches the tracking service when a package is added (PostNL shares nothing without it):
    // a new postcode means taking the package off the service and adding it again, at once
    // the same for another carrier: the service tracks it with that carrier's code from now on
    const carrierChanged = b.carrier !== undefined && b.carrier !== p.carrier_custom;
    if ((postcode !== cleanPostcode(p.postcode) || carrierChanged) && !p.received_at) {
      if (p.registered && !stillFollowed(db, p)) try { await tracker(db).stop([{ number: p.number, carrier: p.carrier_code }]); } catch { /* re-added anyway; the service keeps or drops the old one */ }
      db.prepare("UPDATE parcels SET registered = 0, checked_at = NULL, followup_at = NULL, last_error = '', carrier_code = CASE WHEN ? THEN NULL ELSE carrier_code END WHERE id = ?").run(carrierChanged ? 1 : 0, p.id);
      await refreshParcels(db, tracker, { ids: [p.id] }).catch(() => undefined);
    }
    res.json({ parcel: view(get(db, res, p.id)) });
  });

  /** Check one package now, or every package on the way. */
  r.post("/parcels/:id/check", checkLimit, async (req, res) => {
    const db = getDb();
    const p = get(db, res, idParam(req, "id"));
    if (p.received_at) throw new HttpError(409, "archived", "This package is in the archive and isn't tracked any more.");
    const out = await refreshParcels(db, tracker, { ids: [p.id] });
    res.json({ parcel: view(get(db, res, p.id)), warning: out.errors[0] ?? "" });
  });
  r.post("/parcels-check-all", checkLimit, async (req, res) => {
    const db = getDb();
    const ids = (db.prepare("SELECT id FROM parcels WHERE owner_id = ? AND received_at IS NULL LIMIT 200").all(me(res)) as { id: string }[]).map((x) => x.id);
    const out = ids.length ? await refreshParcels(db, tracker, { ids }) : { updated: 0, errors: [] };
    res.json(out);
  });

  /** You confirm you have it: into the archive, and 17TRACK stops tracking it. */
  r.post("/parcels/:id/received", async (req, res) => {
    const db = getDb();
    const p = get(db, res, idParam(req, "id"));
    if (p.received_at) return res.json({ parcel: view(p) });
    const now = Date.now();
    db.prepare("UPDATE parcels SET received_at = ?, updated_at = ? WHERE id = ?").run(now, now, p.id);
    if (p.registered && !stillFollowed(db, p)) {
      try { await tracker(db).stop([{ number: p.number, carrier: p.carrier_code }]); } catch { /* archived anyway; 17TRACK stops by itself later */ }
    }
    logSecurityEvent(db, "parcel_received", ctx(req, res), { parcelId: p.id });
    res.json({ parcel: view(get(db, res, p.id)) });
  });

  /** Back from the archive (e.g. confirmed by mistake). */
  r.post("/parcels/:id/restore", (req, res) => {
    const db = getDb();
    const p = get(db, res, idParam(req, "id"));
    if (!p.received_at) return res.json({ parcel: view(p) });
    if (db.prepare("SELECT 1 FROM parcels WHERE owner_id = ? AND number = ? AND received_at IS NULL").get(me(res), p.number)) throw new HttpError(409, "conflict", "You're already following another package with this number.");
    db.prepare("UPDATE parcels SET received_at = NULL, registered = 0, checked_at = NULL, updated_at = ? WHERE id = ?").run(Date.now(), p.id);
    res.json({ parcel: view(get(db, res, p.id)) });
  });

  r.delete("/parcels/:id", async (req, res) => {
    const db = getDb();
    const p = get(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM parcels WHERE id = ?").run(p.id);
    if (p.registered && !p.received_at && !stillFollowed(db, p)) {
      try { await tracker(db).stop([{ number: p.number, carrier: p.carrier_code }]); } catch { /* deleted anyway */ }
    }
    logSecurityEvent(db, "delete", ctx(req, res), { what: "parcel", parcelId: p.id });
    res.json({ ok: true });
  });

  return r;
}
