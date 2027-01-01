/** Hash navigation: #songs, #song/<id>, #teach/<song id>, #chords/<song id>, #setlists, #setlist/<id>, #sing/<song id>, #stage/<setlist id>,
 *  #offline (downloaded setlists), #settings, #whatsnew. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "songs" | "song" | "teach" | "chords" | "setlists" | "setlist" | "sing" | "stage" | "offline" | "settings" | "whatsnew";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = ""] = hash.replace(/^#\/?/, "").split("/");
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(b) ? b : "";
  if ((a === "song" || a === "teach" || a === "chords" || a === "setlist" || a === "sing" || a === "stage") && id) return { view: a, id };
  if (a === "setlists" || a === "offline" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "songs", id: "" };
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
