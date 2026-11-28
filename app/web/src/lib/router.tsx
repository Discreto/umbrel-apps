/** Hash navigation (#overview, #mortgage …). Filters travel in memory, not in the URL. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export const VIEWS = ["overview", "transactions", "upload", "holidays", "subscriptions", "mortgage", "tax", "settings", "whatsnew"] as const;
export type View = (typeof VIEWS)[number];
export type Params = Record<string, string>;
interface Nav { view: View; params: Params; go: (view: View, params?: Params) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;
const fromHash = (): View => { const h = location.hash.slice(1).split("?")[0] as View; return VIEWS.includes(h) ? h : "overview"; };

export function Router({ children }: { children: ReactNode }) {
  const [nav, setNav] = useState({ view: fromHash(), params: {} as Params, nonce: 0 });
  useEffect(() => {
    const on = () => setNav((n) => ({ view: fromHash(), params: n.view === fromHash() ? n.params : {}, nonce: n.nonce + 1 }));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (view: View, params: Params = {}) => {
    setNav((n) => ({ view, params, nonce: n.nonce + 1 }));
    if (location.hash !== `#${view}`) history.pushState(null, "", `#${view}`);
    window.scrollTo(0, 0);
  };
  return <Ctx.Provider value={{ ...nav, go }}>{children}</Ctx.Provider>;
}
