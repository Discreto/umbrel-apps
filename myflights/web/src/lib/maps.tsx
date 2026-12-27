/** How this person's maps look (Settings → Maps and photos): the style's tiles and its credit, for every map in the app.
 *  Tiles are served and cached by the Umbrel (server routes/tiles.ts). */
import { useEffect, useSyncExternalStore } from "react";
import { TILE } from "@/components/route-map";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export type MapStyle = "quiet" | "standard" | "humanitarian" | "cycling" | "topographic" | "satellite";
export interface MapPrefs { style: MapStyle; autoPhotos: boolean }
interface Source { name: string; url: string }

const OSM: Source = { name: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" };
const FRANCE: Source = { name: "OSM France", url: "https://www.openstreetmap.fr/" };
export const STYLES: { id: MapStyle; label: string; what: string; credit: Source[] }[] = [
  { id: "quiet", label: "Quiet", what: "Soft greys, dark in dark mode", credit: [OSM] },
  { id: "standard", label: "Standard", what: "OpenStreetMap in full colour", credit: [OSM] },
  { id: "humanitarian", label: "Humanitarian", what: "Clear roads and towns", credit: [OSM, { name: "Humanitarian OSM Team", url: "https://www.hotosm.org/" }, FRANCE] },
  { id: "cycling", label: "Cycling", what: "Cycle routes and hills", credit: [OSM, { name: "CyclOSM", url: "https://www.cyclosm.org/" }, FRANCE] },
  { id: "topographic", label: "Topographic", what: "Heights and contour lines", credit: [OSM, { name: "SRTM", url: "https://www.earthdata.nasa.gov/data/instruments/srtm" }, { name: "OpenTopoMap (CC BY-SA)", url: "https://opentopomap.org/about" }] },
  { id: "satellite", label: "Satellite", what: "The Earth from space", credit: [{ name: "Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)", url: "https://s2maps.eu" }] },
];

let prefs: MapPrefs | null = null, owner: string | null = null;
const listeners = new Set<() => void>();
const set = (p: MapPrefs | null) => { prefs = p; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** The signed-in person's choice; null until it is known. */
export function useMapPrefs(): MapPrefs | null {
  const user = useAuth().user?.username ?? null;
  const now = useSyncExternalStore(subscribe, () => prefs);
  useEffect(() => {
    if (!user || owner === user) return;
    owner = user; set(null);
    // no answer: the maps still show, in the usual style
    api<MapPrefs>("GET", "/api/settings/maps").then(set, () => { owner = null; set({ style: "quiet", autoPhotos: true }); });
  }, [user]);
  return now;
}
export const saveMapPrefs = async (p: MapPrefs) => set(await api<MapPrefs>("PUT", "/api/settings/maps", p));

export const MAX_ZOOM = 10;
export const tileUrl = (style: MapStyle, z: number, x: number, y: number) => `/api/map-tiles/${style}/${z}/${x}/${y}.png`;
/** How a style is toned (styles/globals.css): the quiet one is grey and turns dark, the others only dim in dark mode. */
export const toneOf = (style: MapStyle) => (style === "quiet" ? "map-quiet" : "map-colour");

/** The tiles that cover a box of w by h whose top left corner is at world pixel (ox, oy) at zoom z. */
export function MapTiles({ ox, oy, w, h, z, className }: { ox: number; oy: number; w: number; h: number; z: number; className?: string }) {
  const style = useMapPrefs()?.style;
  if (!style || !w || !h) return null;
  const n = 2 ** z, tiles = [];
  for (let x = Math.floor(ox / TILE); x <= Math.floor((ox + w - 1) / TILE); x++)
    for (let y = Math.max(0, Math.floor(oy / TILE)); y <= Math.min(n - 1, Math.floor((oy + h - 1) / TILE)); y++)
      tiles.push(<img key={`${style}/${z}/${x}/${y}`} src={tileUrl(style, z, ((x % n) + n) % n, y)} alt="" width={TILE} height={TILE} draggable={false}
        className="absolute max-w-none select-none" style={{ left: x * TILE - ox, top: y * TILE - oy }} />);
  return <div className={cn("pointer-events-none absolute inset-0", toneOf(style), className)}>{tiles}</div>;
}

/** Whose map it is, as its licence asks. */
export function MapCredit({ className }: { className?: string }) {
  const style = useMapPrefs()?.style, s = STYLES.find((x) => x.id === style);
  if (!s) return null;
  return <span translate="no" className={cn("absolute right-2 bottom-2 max-w-[calc(100%-1rem)] rounded-xl bg-white/85 px-2 py-0.5 text-right text-[10px] leading-snug text-neutral-700", className)}>
    © {s.credit.map((c, i) => <span key={c.name}>{i > 0 && ", "}<a href={c.url} target="_blank" rel="noopener noreferrer" className="underline">{c.name}</a></span>)}</span>;
}
/** The same for a small cover, where links can't be: the trip's own map has them. */
export function MapCreditShort() {
  const style = useMapPrefs()?.style;
  return style ? <>{style === "satellite" ? "© EOX, Copernicus Sentinel" : `© ${STYLES.find((x) => x.id === style)!.credit.map((c) => c.name).filter((n) => n !== FRANCE.name).join(", ")}`}</> : null;
}
