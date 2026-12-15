import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { APP } from "@/app.config";

/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs). */
/** "system" follows the device's light/dark setting (the default); light/dark are a fixed choice. */
export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";
const KEY = `${APP.id}-theme`;
const query = () => window.matchMedia("(prefers-color-scheme: dark)");
const Ctx = createContext<{ theme: Theme; choice: ThemeChoice; setChoice: (t: ThemeChoice) => void }>({ theme: "dark", choice: "system", setChoice: () => {} });
/** theme = what is shown now (light or dark); choice = what the person picked. */
export const useTheme = () => useContext(Ctx);

function stored(): ThemeChoice {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "system"; } catch { return "system"; }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<ThemeChoice>(stored);
  const [systemDark, setSystemDark] = useState(() => query().matches);
  useEffect(() => {
    const mq = query(), on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const theme: Theme = choice === "system" ? (systemDark ? "dark" : "light") : choice;
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#09090b" : "#fafafa");
  }, [theme]);
  useEffect(() => { try { choice === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, choice); } catch { /* private mode */ } }, [choice]);
  return <Ctx.Provider value={{ theme, choice, setChoice }}>{children}</Ctx.Provider>;
}
