/** Hash navigation: #jobs, #job/<id>, #assessment/<id>, #improve/<jobId>/<cvId>, #cvs, #feed, #archive, #settings, #whatsnew.
 *  Older links (#/jobs/<id>, #/assessments/<id>) still work. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type View = "jobs" | "job" | "assessment" | "improve" | "cvs" | "feed" | "archive" | "settings" | "whatsnew";
interface Route { view: View; id: string; id2: string }
interface Nav extends Route { go: (path: string) => void; nonce: number }

const Ctx = createContext<Nav | null>(null);
export const useNav = () => useContext(Ctx)!;

export function parse(hash: string): Route {
  const [a = "", b = "", c = ""] = hash.replace(/^#\/?/, "").split("/");
  const ok = (v: string) => (/^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : "");
  const id = ok(b), id2 = ok(c);
  if ((a === "job" || a === "jobs") && id) return { view: "job", id, id2: "" };
  if ((a === "assessment" || a === "assessments") && id) return { view: "assessment", id, id2: "" };
  if (a === "improve" && id && id2) return { view: "improve", id, id2 };
  if (a === "settings" || a === "whatsnew" || a === "feed" || a === "archive" || a === "cvs") return { view: a, id: "", id2: "" };
  if (a === "jobs") return { view: "jobs", id: "", id2: "" };
  return { view: "cvs", id: "", id2: "" };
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
