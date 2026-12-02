/**
 * The apps the Launcher knows by name: this store's apps and Umbrel itself (added automatically, once each),
 * and other Umbrel apps that are often published through a tunnel (offered, never added on their own).
 * Each lives at "<sub>.<your domain>". The list is fixed in code; the browser only says which to add.
 */
import { getSetting, setSetting, type DB } from "./db.js";

export interface KnownApp { icon: string; name: string; sub: string; note: string; auto: boolean; formerly?: string[]; formerlySub?: string }
export const CATALOGUE: readonly KnownApp[] = [
  { icon: "umbrel", name: "Umbrel", sub: "dashboard", note: "Your Umbrel home screen", auto: true },
  { icon: "myfinances", name: "MyFinances", sub: "myfinances", note: "Bank uploads, spending, mortgage and taxes", auto: true },
  { icon: "streamscout", name: "StreamScout", sub: "streamscout", note: "Where series and movies stream", auto: true },
  { icon: "cvmatcher", name: "CV Matcher", sub: "cvmatcher", note: "Your CVs against jobs", auto: true },
  { icon: "myparcels", name: "MyParcels", sub: "myparcels", note: "Your packages on their way", auto: true },
  { icon: "mycollections", name: "MyCollections", sub: "mycollections", note: "Pins, lanyards and other collections", auto: true },
  { icon: "mypictures", name: "MyGallery", sub: "mygallery", note: "Your photos and videos", auto: true, formerly: ["MyPictures"], formerlySub: "mypictures" },
  { icon: "myflights", name: "MyFlights", sub: "myflights", note: "Your flights, delays and gates", auto: true },
  { icon: "homeassistant", name: "Home Assistant", sub: "homeassistant", note: "Your smart home", auto: false },
  { icon: "files", name: "File Browser", sub: "files", note: "Your files on the Umbrel", auto: false },
];
export const ICONS = ["", ...CATALOGUE.map((a) => a.icon)] as const;

/** Which apps were added automatically before (so a tile you removed isn't added again), and whether to do it. */
export function readCatalogueState(db: DB, userId: string): { autoAdd: boolean; seen: string[] } {
  let seen: string[] = [];
  try { const v = JSON.parse(getSetting(db, `auto_added:${userId}`)?.value ?? "[]"); if (Array.isArray(v)) seen = v.filter((x): x is string => typeof x === "string"); } catch { /* start fresh */ }
  return { autoAdd: getSetting(db, `auto_add:${userId}`)?.value !== "0", seen };
}
export function markSeen(db: DB, userId: string, subs: string[]) {
  // an app that moved address counts as seen under both names
  subs = subs.flatMap((x) => [x, ...CATALOGUE.filter((a) => a.formerlySub === x || a.sub === x).flatMap((a) => [a.sub, a.formerlySub ?? a.sub])]);
  const s = readCatalogueState(db, userId);
  setSetting(db, `auto_added:${userId}`, JSON.stringify([...new Set([...s.seen, ...subs])].filter((x) => CATALOGUE.some((a) => a.sub === x))));
}
export const setAutoAdd = (db: DB, userId: string, on: boolean) => setSetting(db, `auto_add:${userId}`, on ? "1" : "0");
