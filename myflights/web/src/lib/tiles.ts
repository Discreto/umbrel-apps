/** Map tiles (served and cached by the Umbrel, see server routes/tiles.ts) that cover a box whose top left corner is
 *  at world pixel (ox, oy) at zoom z. */
import { TILE } from "@/components/route-map";

export interface Tile { key: string; src: string; left: number; top: number }
export const MAX_ZOOM = 10;

export function tilesFor(ox: number, oy: number, w: number, h: number, z: number): Tile[] {
  const n = 2 ** z, out: Tile[] = [];
  for (let x = Math.floor(ox / TILE); x <= Math.floor((ox + w - 1) / TILE); x++)
    for (let y = Math.max(0, Math.floor(oy / TILE)); y <= Math.min(n - 1, Math.floor((oy + h - 1) / TILE)); y++)
      out.push({ key: `${z}/${x}/${y}`, src: `/api/map-tiles/${z}/${((x % n) + n) % n}/${y}.png`, left: x * TILE - ox, top: y * TILE - oy });
  return out;
}
