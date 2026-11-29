/** Hash navigation: #jobs, #job/<id>, #assessment/<id>, #improve/<cvId>, #feed, #settings, #whatsnew.
 *  Older links (#/jobs/<id>, #/assessments/<id>) still work. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "jobs" | "job" | "assessment" | "improve" | "feed" | "settings" | "whatsnew";
interface Route { view: View; id: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = ""] = hash.replace(/^#\/?/, "").split("/");
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(b) ? b : "";
  if ((a === "job" || a === "jobs") && id) return { view: "job", id };
  if ((a === "assessment" || a === "assessments") && id) return { view: "assessment", id };
  if (a === "improve" && id) return { view: "improve", id };
  if (a === "settings" || a === "whatsnew" || a === "feed") return { view: a, id: "" };
  return { view: "jobs", id: "" };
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
