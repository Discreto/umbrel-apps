/** App-wide data the screens share: settings, categories, countries, holidays. */
import { currentLang, regionName } from "@/lib/i18n";
import type { Category, Country } from "@finances/shared";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";

export interface CategoryWithCount extends Category { count: number }
export interface TripLite { id: number; name: string; country: string | null; startDate: string; endDate: string }
export interface AppData {
  settings: Record<string, any>;
  categories: CategoryWithCount[];
  countries: Country[];
  trips: TripLite[];
  reload: () => Promise<void>;
  catById: (id: number | null | undefined) => CategoryWithCount | undefined;
  catByName: (name: string) => CategoryWithCount | undefined;
  countryName: (code: string | null | undefined) => string;
  sortedCategories: () => CategoryWithCount[];
}

const Ctx = createContext<AppData | null>(null);
export const useData = () => useContext(Ctx)!;

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Pick<AppData, "settings" | "categories" | "countries" | "trips"> | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    const [settings, categories, countries, trips] = await Promise.all([api("/settings"), api("/categories"), api("/countries"), api("/trips")]);
    setState({ settings, categories, countries, trips });
  }, []);
  useEffect(() => { reload().catch((e) => setError(String(e.message || e))); }, [reload]);
  if (error) return <div className="container-xl view"><div className="card empty"><h2 className="card-title">Can't reach the app</h2><p>{error}</p></div></div>;
  if (!state) return null;
  const catById = (id: number | null | undefined) => state.categories.find((c) => c.id === id);
  const catByName = (name: string) => state.categories.find((c) => c.name === name);
  const countryName = (code: string | null | undefined) => regionName(code, state.countries.find((c) => c.code === code)?.name);
  const sortedCategories = () => {
    const order = (c: Category) => (c.kind === "transfer" ? 2 : c.kind === "income" ? 1 : 0);
    const tops = state.categories.filter((c) => !c.parentId).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
    return tops.flatMap((t) => [t, ...state.categories.filter((c) => c.parentId === t.id).sort((a, b) => a.name.localeCompare(b.name))]);
  };
  // country names in the chosen language, sorted for it
  const countries = state.countries.map((c) => ({ ...c, name: regionName(c.code, c.name) })).sort((a, b) => a.name.localeCompare(b.name, currentLang()));
  return <Ctx.Provider value={{ ...state, countries, reload, catById, catByName, countryName, sortedCategories }}>{children}</Ctx.Provider>;
}
