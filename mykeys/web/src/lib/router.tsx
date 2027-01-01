/** Hash navigation: #keys, #apps, #settings, #whatsnew. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "keys" | "apps" | "settings" | "whatsnew";
interface Route { view: View }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const a = hash.replace(/^#\/?/, "").split("/")[0];
  return { view: a === "apps" || a === "settings" || a === "whatsnew" ? a : "keys" };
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
