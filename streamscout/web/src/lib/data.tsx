/** Settings, the VPN catalogue and the account, loaded once after sign-in and shared by every screen. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Loading } from "@/components/kit/blocks";
import type { MyKeysInfo } from "@/components/kit/apis";
import { api } from "./api";

export interface Settings {
  homeCountry: string; myServices: string[]; vpnProvider: string; customVpnCountries: string[];
  hideChannels: boolean; includeSpecials: boolean; hasTmdbKey: boolean; demo?: boolean;
  hasOmdbKey: boolean; hasSaKey: boolean; hasMdblistKey: boolean; myKeys?: MyKeysInfo;
  recGenres: string[]; recAvoid: string[]; recMinRating: number; recSince: number; recOnboarded: boolean;
}
export interface VpnCatalog { vpns: { id: string; name: string; all?: boolean; countries: string[] }[]; special: { id: string; name: string }[]; updated: string }
export interface Me { username: string; codesLeft: number }
export interface Vpn { id: string; name: string; covers: (cc: string) => boolean }

export interface ProviderInfo { key: string; name: string; logo: string | null; channel: boolean; regions: number }
interface Data {
  settings: Settings; vpns: VpnCatalog; me: Me; save: (patch: Record<string, unknown>) => Promise<Settings>; reload: () => Promise<void>; vpn: Vpn | null;
  /** Every streaming service TMDB knows, with its logo (loaded once; empty until then). */
  providers: ProviderInfo[];
  /** The logo of a service by name, the same on every screen (null when TMDB has none). */
  logoFor: (name: string) => string | null;
}
/** Same normalising as the server's providerKey: "Disney Plus" and "Disney+" are one service. */
export const providerKey = (name: string) => String(name || "").toLowerCase().replace(/\s*plus\b/g, "+").replace(/^max$/, "hbo max").replace(/[^a-z0-9+]/g, "");
const Ctx = createContext<Data | null>(null);
export const useData = () => useContext(Ctx)!;

/** The VPN chosen in Settings, or null for "No VPN". */
export function currentVpn(settings: Settings, vpns: VpnCatalog): Vpn | null {
  const id = settings.vpnProvider;
  if (id === "none") return null;
  if (id === "custom") { const set = new Set(settings.customVpnCountries); return { id, name: "My VPN", covers: (c) => set.has(c) }; }
  const v = vpns.vpns.find((x) => x.id === id) ?? vpns.vpns[0];
  if (!v) return null;
  const set = new Set(v.countries);
  return { id: v.id, name: v.name, covers: (c) => Boolean(v.all) || set.has(c) };
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<{ settings: Settings; vpns: VpnCatalog; me: Me } | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  useEffect(() => {
    if (!d?.settings.hasTmdbKey || providers.length) return;
    api<{ providers: ProviderInfo[] }>("api/providers").then((r) => setProviders(r.providers), () => {});
  }, [d?.settings.hasTmdbKey, providers.length]);
  const logoFor = useCallback((name: string) => {
    const k = providerKey(name);
    if (!k) return null;
    const hit = providers.find((p) => p.key === k) ?? providers.find((p) => p.key.startsWith(k) || k.startsWith(p.key));
    return hit?.logo ?? null;
  }, [providers]);
  const reload = useCallback(async () => {
    const [me, settings, vpns] = await Promise.all([api<Me>("api/me"), api<Settings>("api/settings"), api<VpnCatalog>("api/vpns")]);
    setD({ me, settings, vpns });
  }, []);
  useEffect(() => { reload().catch(() => {}); }, [reload]);
  const save = useCallback(async (patch: Record<string, unknown>) => {
    const settings = await api<Settings>("api/settings", { method: "POST", body: patch });
    setD((x) => (x ? { ...x, settings } : x));
    return settings;
  }, []);
  if (!d) return <Loading />;
  return <Ctx.Provider value={{ ...d, save, reload, vpn: currentVpn(d.settings, d.vpns), providers, logoFor }}>{children}</Ctx.Provider>;
}
