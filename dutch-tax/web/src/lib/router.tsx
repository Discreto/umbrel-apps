/** Hash navigation (#overview, #return …), the same way My Finances does it. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export const VIEWS = ["overview", "return", "documents", "guide", "settings", "whatsnew"] as const;
export type View = (typeof VIEWS)[number];
export type Params = Record<string, string>;
interface Nav { view: View; params: Params; go: (view: View, params?: Params) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;
// Older links (#income, #year) still work.
const ALIAS: Record<string, [View, Params]> = { income: ["return", {}], year: ["return", { part: "box3" }] };
const fromHash = (): [View, Params] => { const h = location.hash.slice(1).split("?")[0]; if (ALIAS[h]) return ALIAS[h]; return [VIEWS.includes(h as View) ? (h as View) : "overview", {}]; };

export function Router({ children }: { children: ReactNode }) {
  const [nav, setNav] = useState(() => { const [view, params] = fromHash(); return { view, params, nonce: 0 }; });
  useEffect(() => {
    const on = () => setNav((n) => { const [view, params] = fromHash(); return { view, params: n.view === view && !Object.keys(params).length ? n.params : params, nonce: n.nonce + 1 }; });
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (view: View, params: Params = {}) => {
    setNav((n) => ({ view, params, nonce: n.nonce + 1 }));
    if (location.hash !== `#${view}`) history.pushState(null, "", `#${view}`);
    window.scrollTo(0, 0);
    document.getElementById("main")?.scrollTo(0, 0);
  };
  return <Ctx.Provider value={{ ...nav, go }}>{children}</Ctx.Provider>;
}

/** In-memory navigation for when the app is embedded in another app: the host owns the URL. */
export function MemoryRouter({ children, initial = "overview", onChange }: { children: ReactNode; initial?: View; onChange?: (view: View) => void }) {
  const [nav, setNav] = useState({ view: initial, params: {} as Params, nonce: 0 });
  const go = (view: View, params: Params = {}) => {
    setNav((n) => ({ view, params, nonce: n.nonce + 1 }));
    onChange?.(view);
    window.scrollTo(0, 0);
    document.getElementById("main")?.scrollTo(0, 0);
  };
  return <Ctx.Provider value={{ ...nav, go }}>{children}</Ctx.Provider>;
}
