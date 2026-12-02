/** Hash navigation: #home, #search, #settings, #whatsnew. Older links (#prefs, #security) open Settings. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "home" | "search" | "watchlist" | "library" | "settings" | "whatsnew";
interface Nav { view: View; go: (view: string) => void; nonce: number }
const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;
const fromHash = (): View => {
  const h = location.hash.slice(1);
  return h === "settings" || h === "prefs" || h === "security" ? "settings" : h === "whatsnew" ? "whatsnew" : h === "search" ? "search" : h === "library" ? "library" : h === "watchlist" ? "watchlist" : "home";
};

export function Router({ children }: { children: ReactNode }) {
  const [nav, setNav] = useState({ view: fromHash(), nonce: 0 });
  useEffect(() => {
    const on = () => setNav((n) => ({ view: fromHash(), nonce: n.nonce + 1 }));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (view: string) => {
    if (location.hash !== `#${view}`) history.pushState(null, "", `#${view}`);
    setNav((n) => ({ view: fromHash(), nonce: n.nonce + 1 }));
    window.scrollTo(0, 0);
    document.getElementById("main")?.scrollTo(0, 0);
  };
  return <Ctx.Provider value={{ ...nav, go }}>{children}</Ctx.Provider>;
}
