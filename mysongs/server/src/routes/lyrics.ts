/** Finding lyrics online, and its key. Searching is for everyone signed in; the key is for admins who confirmed
 *  their password, is stored encrypted and is never sent back [A01-2, A04-2]. */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { defaultLyricsFetch, findSongs, getLyrics, KEY_SHAPE, lyricsApiStatus, lyricsKey, saveLyricsKey, TRACK_ID, type LyricsFetch } from "../lyrics-api.js";
import { myKeysState, type MyKeysLink } from "../mykeys/client.js";
import { requireAdmin, requireRecentAuth } from "../security/auth.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { parseBody } from "../validation.js";
import { oneLine } from "./songs.js";

export function lyricsRouter(getDb: () => DB, settingsKey: Buffer, doFetch: LyricsFetch = defaultLyricsFetch, link?: MyKeysLink): Router {
  const r = Router();
  const key = () => {
    const k = lyricsKey(getDb(), settingsKey);
    if (!k) throw new HttpError(409, "lyrics_off", "Finding lyrics online isn't set up. An admin can add the Spotify81 key in Settings → APIs.");
    return k;
  };
  // each search or pick is one request of the owner's plan
  const limit = rateLimit("lyrics", 40, 10 * 60_000);

  r.get("/lyrics", (_req, res) => { res.json({ ready: !!lyricsKey(getDb(), settingsKey) }); });
  // POST: what someone searches for stays out of addresses and access logs
  r.post("/lyrics/search", limit, async (req, res) => {
    const b = parseBody(z.object({ q: oneLine(150).min(2, "Write the song's title.") }).strict(), req.body);
    res.json({ songs: await findSongs(b.q, key(), doFetch) });
  });
  r.post("/lyrics/get", limit, async (req, res) => {
    const b = parseBody(z.object({ id: z.string().regex(TRACK_ID) }).strict(), req.body);
    res.json(await getLyrics(b.id, key(), doFetch));
  });

  const keys = (db: DB) => ({ apis: lyricsApiStatus(db, settingsKey), myKeys: myKeysState(db) });
  // asks MyKeys first, so a key added there a moment ago is here when this page opens
  r.get("/settings/apis", requireAdmin(getDb), async (_req, res) => { await link?.sync(); res.json(keys(getDb())); });
  /** RapidAPI has one key for all its services, but a subscription for each: one search shows whether it works here. */
  r.post("/settings/apis/spotify81/check", requireAdmin(getDb), limit, async (_req, res) => { await findSongs("Amália", key(), doFetch); res.json({ ok: true }); });
  r.put("/settings/apis/spotify81", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ key: z.string().trim().max(100).regex(KEY_SHAPE, "Paste your RapidAPI key (letters and digits, from the X-RapidAPI-Key field).") }).strict(), req.body);
    saveLyricsKey(db, settingsKey, b.key);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["spotify81_key"] });
    res.json(keys(db));
  });
  r.delete("/settings/apis/spotify81", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    saveLyricsKey(db, settingsKey, null);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["spotify81_key"], removed: true });
    res.json({ apis: lyricsApiStatus(db, settingsKey) });
  });
  return r;
}
