/** All figures for every year, loaded once and saved automatically (debounced). "Show me an
 *  example" swaps in made-up figures that are never saved. */
import { EXAMPLE, EXAMPLE_INCOME, RATES, YEARS, blankIncomeYear, blankPerson, blankRecord, openYear, type FileEntry, type IncomeYear, type Person, type PublicSettings, type SavedState, type YearRecord } from "@tax/shared";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { loadAll, saveState } from "./api";

const firstOpen = () => YEARS.find(openYear) ?? 2025;
type Saving = "idle" | "saving" | "saved" | "error";

function useStore() {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [real, setReal] = useState<SavedState>({ cur: null, onboarded: false, years: {}, income: {} });
  const [example, setExample] = useState<{ years: Record<string, YearRecord>; income: Record<string, IncomeYear> } | null>(null);
  const [settings, setSettings] = useState<PublicSettings>({ hasKey: false, keyHint: "", model: "", canExtract: true });
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [saving, setSaving] = useState<Saving>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reload = useCallback(() => loadAll().then((d) => { setReal({ ...d.state, income: d.state.income || {} }); setSettings(d.settings); setFiles(d.files); setLoaded(true); }).catch((e) => { setError(e.message); setLoaded(true); }), []);
  useEffect(() => { reload(); }, [reload]);

  const update = useCallback((fn: (s: SavedState) => SavedState) => {
    setReal((prev) => {
      const next = fn(prev);
      clearTimeout(timer.current); setSaving("saving");
      timer.current = setTimeout(() => saveState(next).then(() => setSaving("saved")).catch(() => setSaving("error")), 400);
      return next;
    });
  }, []);

  const years = example?.years ?? real.years;
  const incomeYears = example?.income ?? real.income ?? {};
  const cur = real.cur && RATES[real.cur] ? real.cur : firstOpen();
  const rec = (y: number): YearRecord => ({ ...blankRecord(), ...(years[y] || {}) });
  const recIncome = (y: number): IncomeYear => ({ me: { ...blankPerson(), ...(incomeYears[y]?.me || {}) }, partner: { ...blankPerson(), ...(incomeYears[y]?.partner || {}) } });
  const setRec = (y: number, patch: Partial<YearRecord> | ((r: YearRecord) => YearRecord)) => {
    const apply = (r: YearRecord) => (typeof patch === "function" ? patch(r) : { ...r, ...patch });
    if (example) setExample((ex) => ex && ({ ...ex, years: { ...ex.years, [y]: apply({ ...blankRecord(), ...(ex.years[y] || {}) }) } }));
    else update((s) => ({ ...s, years: { ...s.years, [y]: apply({ ...blankRecord(), ...(s.years[y] || {}) }) } }));
  };
  const setPerson = (y: number, who: "me" | "partner", patch: Partial<Person>) => {
    const apply = (all: Record<string, IncomeYear>) => {
      const c = all[y] ? { me: { ...blankPerson(), ...all[y].me }, partner: { ...blankPerson(), ...all[y].partner } } : blankIncomeYear();
      return { ...all, [y]: { ...c, [who]: { ...c[who], ...patch } } };
    };
    if (example) setExample((ex) => ex && ({ ...ex, income: apply(ex.income) }));
    else update((s) => ({ ...s, income: apply(s.income || {}) }));
  };
  const showExample = (on: boolean) => {
    if (!on) return setExample(null);
    const ys: Record<string, YearRecord> = {};
    for (const y of YEARS) { const e = EXAMPLE[y]; ys[y] = { ...blankRecord(), bank: String(e[0]), other: String(e[1]), debt: String(e[2]), act: String(e[3]) }; }
    setExample({ years: ys, income: JSON.parse(JSON.stringify(EXAMPLE_INCOME)) });
  };
  return {
    loaded, error, reload, cur, setCur: (y: number) => update((s) => ({ ...s, cur: y })),
    rec, setRec, recIncome, setPerson, example: Boolean(example), showExample,
    onboarded: real.onboarded, name: real.name || "", finishOnboarding: (name?: string) => update((s) => ({ ...s, onboarded: true, name: name ?? s.name })),
    setName: (name: string) => update((s) => ({ ...s, name })),
    settings, setSettings, files, setFiles, saving,
  };
}
export type Data = ReturnType<typeof useStore>;
const Ctx = createContext<Data | null>(null);
export const useData = () => useContext(Ctx)!;
export function DataProvider({ children }: { children: ReactNode }) { const d = useStore(); return <Ctx.Provider value={d}>{children}</Ctx.Provider>; }
