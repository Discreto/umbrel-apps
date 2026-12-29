/** Screens deeper than a nav item (a job, an assessment) tell the frame what to show in the breadcrumb. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Crumb } from "@/components/kit/app-shell";

const Ctx = createContext<{ crumbs: Crumb[] | undefined; set: (c: Crumb[] | undefined) => void }>({ crumbs: undefined, set: () => {} });
export function CrumbsProvider({ children }: { children: ReactNode }) {
  const [crumbs, set] = useState<Crumb[] | undefined>();
  return <Ctx.Provider value={{ crumbs, set }}>{children}</Ctx.Provider>;
}
export const useCrumbState = () => useContext(Ctx);
/** useCrumbs([{ label: "Senior developer" }]) while the screen is shown. */
export function useCrumbs(crumbs: Crumb[] | undefined, deps: unknown[]) {
  const { set } = useContext(Ctx);
  useEffect(() => { set(crumbs); return () => set(undefined); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
