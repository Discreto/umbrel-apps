/** Hash navigation: #trips, #past-trips, #trip/<id>, #booking/<id>, #flights, #past, #stats, #flight/<id>, #settings, #whatsnew, #offline, #offline/<id>. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "trips" | "past-trips" | "trip" | "booking" | "flights" | "past" | "stats" | "flight" | "settings" | "whatsnew" | "offline";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = ""] = hash.replace(/^#\/?/, "").split("/");
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(b) ? b : "";
  if (a === "offline") return { view: a, id };
  if ((a === "flight" || a === "trip" || a === "booking") && id) return { view: a, id };
  if (a === "flights" || a === "past" || a === "past-trips" || a === "stats" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "trips", id: "" };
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
