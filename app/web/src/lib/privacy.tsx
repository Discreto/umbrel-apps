import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** Privacy mode (Sure's eye button): blurs every amount marked .privacy-sensitive. Remembered per browser. */
const KEY = "finances-privacy";
const Ctx = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} });
export const usePrivacy = () => useContext(Ctx);

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  useEffect(() => {
    document.documentElement.classList.toggle("privacy-mode", hidden);
    try { hidden ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch { /* private mode */ }
  }, [hidden]);
  return <Ctx.Provider value={{ hidden, toggle: () => setHidden((h) => !h) }}>{children}</Ctx.Provider>;
}
