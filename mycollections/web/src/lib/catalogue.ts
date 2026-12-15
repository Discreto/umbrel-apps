/**
 * A collector catalogue's own code for an item, from the address of its page (1.8.0), the same rules as the
 * server's (research/pipeline.ts catalogueFromUrl): "https://colnect.com/en/pins/item/412345-…" → "Colnect 412345".
 * No browser APIs, so the tests use it too.
 */
const SITES: { host: string; name: string; code: (u: URL) => string }[] = [
  { host: "colnect.com", name: "Colnect", code: (u) => u.pathname.match(/\/(\d{3,9})(?:-|\/|$)/)?.[1] ?? "" },
  { host: "numista.com", name: "Numista N#", code: (u) => (u.pathname.match(/pieces(\d{2,9})/) ?? u.search.match(/[?&]id=(\d{2,9})/))?.[1] ?? "" },
  { host: "lastdodo.nl", name: "LastDodo", code: (u) => u.pathname.match(/\/items\/(\d{3,10})(?:-|\/|$)/)?.[1] ?? "" },
  { host: "lastdodo.com", name: "LastDodo", code: (u) => u.pathname.match(/\/items\/(\d{3,10})(?:-|\/|$)/)?.[1] ?? "" },
  { host: "pinpics.com", name: "PinPics PP", code: (u) => (u.pathname.match(/\/pin\/(\d{2,9})(?:-|\/|$)/) ?? u.search.match(/[?&]id=(\d{2,9})/))?.[1] ?? "" },
  { host: "pintradingdb.com", name: "PinTradingDB", code: (u) => (u.pathname.match(/\/(\d{2,9})(?:-|\/|$)/) ?? u.search.match(/[?&](?:id|pin)=(\d{2,9})/))?.[1] ?? "" },
];
const siteOf = (url: string): { u: URL; s: (typeof SITES)[number] } | null => {
  let u: URL; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  const s = SITES.find((x) => h === x.host || h.endsWith(`.${x.host}`));
  return s ? { u, s } : null;
};
/** "Colnect 412345", "PinPics PP141959"; "" when the address isn't a known catalogue's item page. */
export function catalogueCode(url: string): string {
  const x = siteOf(url); if (!x) return "";
  const c = x.s.code(x.u);
  return c ? (x.s.name.endsWith("PP") ? `${x.s.name}${c}` : `${x.s.name} ${c}`) : "";
}
/** The catalogue's name for a page without a number in its address ("PinPics"), "" for other websites. */
export const catalogueName = (url: string) => siteOf(url)?.s.name.replace(/ (N#|PP)$/, "") ?? "";
