/**
 * Map tiles, fetched by the Umbrel and cached on disk, so the browser only talks to this app (privacy, and the page's
 * CSP stays 'self'). Following the tile servers' usage policies: a descriptive User-Agent, caching (30 days), low
 * zoom only, nothing fetched ahead, and each map's credit shown on it (web lib/maps.tsx).
 *
 * Safety [A01-4, A01-6, A06-3]: the style is a name from STYLES and picks a fixed host; the path is built from three
 * validated integers only (z 0-10, x and y within the zoom's grid), redirects refused, a 10 s timeout, 512 KB cap,
 * PNG or JPEG checked by its bytes, cache paths made from the same name and integers under DATA_DIR/tiles, and a
 * rate limit per address.
 */
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { fetchBytes, USER_AGENT, type FetchBytes } from "../outbound.js";
import { HttpError, notFound } from "../security/http.js";
import { rateLimit } from "../security/ratelimit.js";
import { pictureType } from "../trips/covers.js";

type Address = (z: number, x: number, y: number) => string;
const osm: Address = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
/** Free map styles that need no key. "quiet" is the standard map, toned down in the browser. */
const STYLES = new Map<string, Address>([
  ["quiet", osm],
  ["standard", osm],
  ["humanitarian", (z, x, y) => `https://a.tile.openstreetmap.fr/hot/${z}/${x}/${y}.png`],
  ["cycling", (z, x, y) => `https://a.tile-cyclosm.openstreetmap.fr/cyclosm/${z}/${x}/${y}.png`],
  ["topographic", (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`],
  // free for non-commercial use, with its credit (CC BY-NC-SA 4.0)
  ["satellite", (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/${z}/${y}/${x}.jpg`],
]);
export const MAP_STYLES = ["quiet", "standard", "humanitarian", "cycling", "topographic", "satellite"] as const;

const MAX_ZOOM = 10, MAX_AGE = 30 * 86400e3, MAX_BYTES = 512 * 1024;

export function tilesRouter(dataDir: string, fetcher: FetchBytes = fetchBytes): Router {
  const r = Router();
  const limit = rateLimit("map-tiles", 600, 60_000);
  const inflight = new Map<string, Promise<Buffer>>();
  r.get("/map-tiles/:style/:z/:x/:y", limit, async (req, res) => {
    const style = String(req.params.style), address = STYLES.get(style);
    const [z, x, y] = [req.params.z, req.params.x, String(req.params.y).replace(/\.png$/, "")].map((v) => (/^\d{1,4}$/.test(String(v)) ? Number(v) : -1)) as [number, number, number];
    if (!address || z < 0 || z > MAX_ZOOM || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw notFound();
    // the standard map's tiles stay where they were before there were styles
    const file = path.join(dataDir, "tiles", ...(address === osm ? [] : [style]), String(z), String(x), `${y}.png`);
    let tile: Buffer | null = null;
    try { const st = fs.statSync(file); if (Date.now() - st.mtimeMs < MAX_AGE) tile = fs.readFileSync(file); } catch { /* not cached */ }
    if (!tile) {
      let p = inflight.get(file);
      if (!p) {
        p = (async () => {
          const out = await fetcher(address(z, x, y), { headers: { "User-Agent": USER_AGENT, Accept: "image/png,image/jpeg" }, redirect: "error", signal: AbortSignal.timeout(10_000) }, MAX_BYTES);
          if (out.status !== 200 || !pictureType(out.body)) throw new HttpError(502, "tile_failed", "The map couldn't be loaded.");
          fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
          fs.writeFileSync(file, out.body, { mode: 0o600 });
          return out.body;
        })().finally(() => inflight.delete(file));
        inflight.set(file, p);
      }
      try { tile = await p; } catch (e) { throw e instanceof HttpError ? e : new HttpError(502, "tile_failed", "The map couldn't be loaded."); }
    }
    res.setHeader("Content-Type", pictureType(tile) ?? "image/png");
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(tile);
  });
  return r;
}
