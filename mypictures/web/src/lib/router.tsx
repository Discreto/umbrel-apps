/** Hash navigation (start: #folders): #photos, #folders, #folder/<id> (or #folder/none), #shared, #shared/<folder id>, #favourites, #archive, #trash, #settings, #whatsnew. Share links (#s/<token>) are handled in App. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "photos" | "folders" | "folder" | "shared" | "favourites" | "archive" | "trash" | "settings" | "whatsnew";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const slash = raw.indexOf("/");
  const a = slash < 0 ? raw : raw.slice(0, slash), b = slash < 0 ? "" : raw.slice(slash + 1);
  if (a === "folder" && /^([0-9a-f-]{36}|none)$/.test(b)) return { view: "folder", id: b };
  if (a === "shared" && /^[0-9a-f-]{36}$/.test(b)) return { view: "shared", id: b };
  if (a === "shared" || a === "photos" || a === "favourites" || a === "archive" || a === "trash" || a === "settings" || a === "whatsnew") return { view: a, id: "" };
  return { view: "folders", id: "" };
}
export const folderPath = (id: string | null) => `folder/${id ?? "none"}`;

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
