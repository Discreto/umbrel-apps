/**
 * Sections that fold open and shut, for long screens (the mortgage). Which ones are folded is remembered
 * per screen in this browser (a convenience only: everything works without storage).
 */
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Fold = { folded: Set<string>; toggle: (id: string) => void; setAll: (ids: string[] | null) => void; ids: Set<string> };
const FoldCtx = createContext<Fold | null>(null);

const read = (key: string): Set<string> => {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 50) : []); } catch { return new Set(); }
};

/** Wrap a screen; storageKey keeps each screen's folded sections apart. */
export function FoldProvider({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const [folded, setFolded] = useState(() => read(storageKey));
  const [ids] = useState(() => new Set<string>());
  const save = useCallback((s: Set<string>) => { setFolded(s); try { localStorage.setItem(storageKey, JSON.stringify([...s])); } catch { /* private mode */ } }, [storageKey]);
  const toggle = useCallback((id: string) => { const n = new Set(folded); n.has(id) ? n.delete(id) : n.add(id); save(n); }, [folded, save]);
  const setAll = useCallback((list: string[] | null) => save(new Set(list ?? [])), [save]);
  return <FoldCtx.Provider value={{ folded, toggle, setAll, ids }}>{children}</FoldCtx.Provider>;
}

/** "Collapse all" / "Expand all" for the screen. */
export function FoldAllButton() {
  const f = useContext(FoldCtx);
  if (!f) return null;
  const allFolded = f.ids.size > 0 && [...f.ids].every((id) => f.folded.has(id));
  return <Button variant="ghost" onClick={() => f.setAll(allFolded ? null : [...f.ids])}>
    {allFolded ? <><ChevronsUpDown />Expand all</> : <><ChevronsDownUp />Collapse all</>}</Button>;
}

/** A card whose header folds it. Without a FoldProvider it's a plain, always-open card. */
export function FoldSection({ id, title, description, action, children, className, contentClassName }:
  { id: string; title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; contentClassName?: string }) {
  const f = useContext(FoldCtx);
  f?.ids.add(id);
  const open = !f?.folded.has(id);
  return <Card className={cn("fold min-w-0", open ? "gap-4" : "gap-0", className)} data-fold={id} data-state={open ? "open" : "closed"}>
    <CardHeader className={cn(!open && "[.border-b]:pb-0", "max-sm:has-data-[slot=card-action]:grid-cols-1")}>
      <CardTitle className="text-base">
        <button type="button" className="-m-1 flex items-center gap-2 rounded-md p-1 text-left hover:text-foreground/80" aria-expanded={open} onClick={() => f?.toggle(id)}>
          {f && <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />}{title}
        </button>
      </CardTitle>
      {open && description && <CardDescription>{description}</CardDescription>}
      {/* on a phone the buttons go under the title, so the title never has to wrap */}
      {open && action && <CardAction className="flex items-center gap-2 max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-3 max-sm:mt-1 max-sm:justify-self-start">{action}</CardAction>}
    </CardHeader>
    {open && <CardContent className={contentClassName}>{children}</CardContent>}
  </Card>;
}

/** A folding block without a card around it (e.g. a grid of stat cards). */
export function FoldBlock({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  const f = useContext(FoldCtx);
  f?.ids.add(id);
  const open = !f?.folded.has(id);
  return <div className="fold flex flex-col gap-3" data-fold={id} data-state={open ? "open" : "closed"}>
    <button type="button" className="flex items-center gap-2 self-start text-sm font-medium text-muted-foreground hover:text-foreground" aria-expanded={open} onClick={() => f?.toggle(id)}>
      <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />{title}</button>
    {open && children}
  </div>;
}
