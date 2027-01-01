/** The keys, the apps and the keys found in them, as both screens show them. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notify } from "@/lib/toast";
import { t } from "@/lib/i18n";

export interface Overview {
  services: Record<string, { keySet: boolean; keyHint: string; updatedAt: number | null; apps: Record<string, boolean> }>;
  apps: { id: string; seenAt: number | null; has: string[] }[];
  found: { service: string; app: string; ending: string }[];
}
interface Keys { data: Overview | null; problem: string; /** makes a change and shows the result; throws when it fails */ change: (method: string, url: string, body?: unknown, done?: string) => Promise<void> }
const Ctx = createContext<Keys | null>(null);
export const useKeys = () => useContext(Ctx)!;

export function KeysProvider({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth(), [data, setData] = useState<Overview | null>(null), [problem, setProblem] = useState("");
  useEffect(() => {
    if (!isAdmin) return;
    const load = () => { if (!document.hidden) api<Overview>("GET", "/api/keys").then((d) => { setData(d); setProblem(""); }, (e) => setProblem(errorText(e))); };
    load();
    // the apps ask every minute: what they bring along shows up by itself
    const h = setInterval(load, 15_000);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(h); document.removeEventListener("visibilitychange", load); };
  }, [isAdmin]);
  const change: Keys["change"] = async (method, url, body, done) => {
    try { setData(await api<Overview>(method, url, body)); if (done) notify(t(done)); } catch (e) { throw new Error(errorText(e)); }
  };
  return <Ctx.Provider value={{ data, problem, change }}>{children}</Ctx.Provider>;
}
/** An app counts as connected when it asked in the last ten minutes. */
export const connected = (seenAt: number | null) => !!seenAt && Date.now() - seenAt < 10 * 60_000;
