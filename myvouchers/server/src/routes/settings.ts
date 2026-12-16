import type { FileStore } from "../vouchers/files.js";
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import { checkNtfyServer, sendNote, TOPIC_RE, type NotifyFetch } from "../vouchers/notify.js";
import { openCode, type VoucherRow } from "../vouchers/store.js";
import { readSettings, saveNtfyToken, saveOffersCheck, saveOptions } from "../settings.js";

export function settingsRouter(getDb: () => DB, settingsKey: Buffer, notifyFetch?: NotifyFetch, files?: FileStore): Router {
  const r = Router();

  // ---- Reminders and notifications (ntfy): each person's own; checking offers pages: admins, for everyone
  r.get("/settings/vouchers", (_req, res) => {
    res.json(readSettings(getDb(), res.locals.userId));
  });
  /** Saving the ntfy server or token needs your password again: they decide where notifications go. */
  r.put("/settings/vouchers", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      offersCheck: z.boolean(),
      ntfyServer: z.string().max(300),
      ntfyTopic: z.string().trim().max(64).refine((t) => t === "" || TOPIC_RE.test(t), "Topics use letters, digits, - and _ only (up to 64)."),
      ntfyToken: z.string().trim().regex(/^tk_[A-Za-z0-9]{10,100}$/, "ntfy access tokens start with tk_.").nullable().optional(),
      remindDays: z.array(z.number().int().min(0).max(365)).max(5),
      notifyOffers: z.boolean(),
      lang: z.enum(["en", "pt"]),
    }).strict(), req.body);
    const admin = isAdmin(res);
    if (!admin && b.offersCheck !== readSettings(db).offersCheck) {
      logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "offers_check" });
      throw new HttpError(403, "forbidden", "Only an admin can switch the daily offers check on or off.");
    }
    const server = await checkNtfyServer(b.ntfyServer || "https://ntfy.sh");
    tx(db, () => {
      saveOptions(db, res.locals.userId, { ...b, ntfyServer: server });
      if (admin) saveOffersCheck(db, b.offersCheck);
      if (b.ntfyToken !== undefined) saveNtfyToken(db, settingsKey, res.locals.userId, b.ntfyToken);
    });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["voucher_options", ...(b.ntfyToken !== undefined ? ["ntfy_token"] : [])] });
    res.json(readSettings(db, res.locals.userId));
  });
  r.post("/settings/ntfy/test", rateLimit("ntfy-test", 10, 10 * 60_000), async (_req, res) => {
    const db = getDb();
    const pt = readSettings(db, res.locals.userId).lang === "pt";
    await sendNote(db, settingsKey, res.locals.userId, { title: "MyVouchers", message: pt ? "As notificações funcionam. Vai recebê-las aqui antes de um vale expirar." : "Notifications work. You'll get them here before a voucher expires.", tags: ["gift"] }, notifyFetch, true);
    res.json({ ok: true });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  r.get("/settings/public-address", (_req, res) => {
    res.json(readPublicAddress(getDb()));
  });
  r.put("/settings/public-address", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ url: z.string().max(300), redirect: z.boolean() }).strict(), req.body);
    const url = cleanPublicAddress(b.url);
    if (url === null) throw new HttpError(400, "bad_request", "Enter an https address like https://app.example.com (no path).");
    savePublicAddress(db, url, b.redirect);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["public_address", "public_address_redirect"], redirect: !!url && b.redirect });
    res.json(readPublicAddress(db));
  });

  r.get("/security/events", (req, res) => {
    const { limit, offset } = pagination(req);
    // admins see everyone's sign-in activity; everyone else sees their own [A01-2]
    const mine = isAdmin(res) ? null : (res.locals.userId as string);
    const rows = getDb()
      .prepare("SELECT ts, event, ip, request_id, detail FROM security_events WHERE (? IS NULL OR user_id = ?) ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(mine, mine, limit, offset) as { ts: number; event: string; ip: string; request_id: string; detail: string }[];
    res.json({ events: rows.map((e) => ({ ts: e.ts, event: e.event, ip: e.ip, requestId: e.request_id, detail: JSON.parse(e.detail) })) });
  });

  // Everything you keep here, as JSON (personal data portability), codes and PINs included: password first.
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM vouchers WHERE owner_id = ? ORDER BY expires_on IS NULL, expires_on").all(res.locals.userId) as unknown as VoucherRow[];
    const data = {
      exportedAt: new Date().toISOString(),
      vouchers: rows.map((v) => ({
        organisation: v.organisation, title: v.title, website: v.website, currency: v.currency,
        amount: v.amount === null ? null : v.amount / 100, balance: v.balance === null ? null : v.balance / 100, expiresOn: v.expires_on,
        code: openCode(settingsKey, v.id, "code", v.code_enc), pin: openCode(settingsKey, v.id, "pin", v.pin_enc), note: v.note,
        status: v.status, usedAt: v.used_at ? new Date(v.used_at).toISOString() : null, offersUrl: v.offers_url, offersKeywords: v.offers_keywords,
        createdAt: new Date(v.created_at).toISOString(),
        // photos and PDFs aren't in this file (they are in Umbrel's backups); their names are listed
        files: (db.prepare("SELECT name, type FROM voucher_files WHERE voucher_id = ? ORDER BY created_at").all(v.id) as { name: string; type: string }[]),
      })),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="myvouchers-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    const gone = db.prepare("SELECT f.id FROM voucher_files f JOIN vouchers v ON v.id = f.voucher_id WHERE v.owner_id = ?").all(res.locals.userId) as { id: string }[];
    tx(db, () => { db.prepare("DELETE FROM vouchers WHERE owner_id = ?").run(res.locals.userId); });
    for (const f of gone) files?.remove(f.id);
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
