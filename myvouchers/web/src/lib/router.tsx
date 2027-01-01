/** Hash navigation: #vouchers, #archive, #voucher/<id>, #settings, #whatsnew, #offline, #offline/<id>. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "vouchers" | "archive" | "voucher" | "settings" | "whatsnew" | "offline";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = ""] = hash.replace(/^#\/?/, "").split("/");
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(b) ? b : "";
  if (a === "offline") return { view: a, id };
  if (a === "voucher" && id) return { view: "voucher", id };
  if (a === "archive" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "vouchers", id: "" };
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
