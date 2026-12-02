/**
 * Map tiles for the route map, fetched by the Umbrel from OpenStreetMap and cached on disk, so the browser
 * only talks to this app (privacy, and the page's CSP stays 'self'). Following the OSM tile usage policy:
 * a descriptive User-Agent, caching (30 days), low zoom only, and attribution shown under the map.
 *
 * Safety [A01-4, A01-6, A06-3]: a fixed host, the path built from three validated integers only (z 0-10,
 * x and y within the zoom's grid), redirects refused, a 10 s timeout, 512 KB cap, PNG checked by its bytes,
 * cache paths made from the same integers under DATA_DIR/tiles, and a rate limit per user.
 */
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { HttpError, notFound } from "../security/http.js";
import { rateLimit } from "../security/ratelimit.js";

export const TILE_HOST = "https://tile.openstreetmap.org";
const MAX_ZOOM = 10, MAX_AGE = 30 * 86400e3;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export type TileFetch = (url: string, init: { headers: Record<string, string>; redirect: "error"; signal: AbortSignal }) => Promise<{ status: number; body: Buffer }>;
export const defaultTileFetch: TileFetch = async (url, init) => {
  const r = await fetch(url, init);
  const reader = r.body?.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  if (reader) for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 512 * 1024) { await reader.cancel(); throw new HttpError(502, "tile_too_large", "Map tile too large."); }
    chunks.push(value);
  }
  return { status: r.status, body: Buffer.concat(chunks) };
};

export function tilesRouter(dataDir: string, fetcher: TileFetch = defaultTileFetch): Router {
  const r = Router();
  const limit = rateLimit("map-tiles", 600, 60_000);
  const inflight = new Map<string, Promise<Buffer>>();
  r.get("/map-tiles/:z/:x/:y", limit, async (req, res) => {
    const [z, x, y] = [req.params.z, req.params.x, String(req.params.y).replace(/\.png$/, "")].map((v) => (/^\d{1,4}$/.test(String(v)) ? Number(v) : -1));
    if (z! < 0 || z! > MAX_ZOOM || x! < 0 || y! < 0 || x! >= 2 ** z! || y! >= 2 ** z!) throw notFound();
    const file = path.join(dataDir, "tiles", String(z), String(x), `${y}.png`);
    let png: Buffer | null = null;
    try { const st = fs.statSync(file); if (Date.now() - st.mtimeMs < MAX_AGE) png = fs.readFileSync(file); } catch { /* not cached */ }
    if (!png) {
      const key = `${z}/${x}/${y}`;
      let p = inflight.get(key);
      if (!p) {
        p = (async () => {
          const out = await fetcher(`${TILE_HOST}/${z}/${x}/${y}.png`, {
            headers: { "User-Agent": "MyFlights/1 (self-hosted Umbrel app; https://github.com/Discreto/umbrel-apps)", Accept: "image/png" },
            redirect: "error", signal: AbortSignal.timeout(10_000),
          });
          if (out.status !== 200 || out.body.length < 8 || !out.body.subarray(0, 8).equals(PNG)) throw new HttpError(502, "tile_failed", "The map couldn't be loaded.");
          fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
          fs.writeFileSync(file, out.body, { mode: 0o600 });
          return out.body;
        })().finally(() => inflight.delete(key));
        inflight.set(key, p);
      }
      try { png = await p; } catch (e) { throw e instanceof HttpError ? e : new HttpError(502, "tile_failed", "The map couldn't be loaded."); }
    }
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(png);
  });
  return r;
}
