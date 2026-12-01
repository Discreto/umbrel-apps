/** Hash navigation: #photos, #tag/<tag>, #shared, #tags, #settings, #whatsnew. Share links (#s/<token>) are handled in App. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "photos" | "tag" | "shared" | "tags" | "settings" | "whatsnew";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const slash = raw.indexOf("/");
  const a = slash < 0 ? raw : raw.slice(0, slash), b = slash < 0 ? "" : raw.slice(slash + 1);
  if (a === "tag" && b) {
    let tag = "";
    try { tag = decodeURIComponent(b); } catch { /* bad escape */ }
    if (tag && tag.length <= 40 && !/[<>,]/.test(tag)) return { view: "tag", id: tag };
  }
  if (a === "shared" || a === "tags" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "photos", id: "" };
}
export const tagPath = (tag: string) => `tag/${encodeURIComponent(tag)}`;

export function Router({ children }: { children: ReactNode }) {
  const [nav, setNav] = useState(() => ({ ...parse(location.hash), nonce: 0 }));
  useEffect(() => {
    const on = () => setNav((n) => ({ ...parse(location.hash), nonce: n.nonce + 1 }));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (path: string) => {
    setNav((n) => ({ ...parse(`#${path}`), nonce: n.nonce + 1 }));
    if (location.hash !== `#${path}`) history.pushState(null, "", `#${path}`);
    window.scrollTo(0, 0);
    document.getElementById("main")?.scrollTo(0, 0);
  };
  return <Ctx.Provider value={{ ...nav, go }}>{children}</Ctx.Provider>;
}
