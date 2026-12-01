/** Hash navigation: #collections, #collection/<id>, #wishlist, #stats, #settings, #whatsnew. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "collections" | "collection" | "wishlist" | "stats" | "settings" | "whatsnew";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = ""] = hash.replace(/^#\/?/, "").split("/");
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(b) ? b : "";
  if (a === "collection" && id) return { view: "collection", id };
  if (a === "wishlist" || a === "stats" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "collections", id: "" };
}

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
