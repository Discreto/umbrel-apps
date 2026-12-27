/** Adding a flight or booking from anywhere: the Add menu (on a screen, or the + of the phone's bar) and its dialogs.
 *  On a trip's screen what you add goes into that trip. */
import { Plus } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AddFlight } from "@/components/add-flight";
import { BookingForm } from "@/components/booking-form";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { KIND, KINDS, type Kind } from "@/lib/trips";

interface Into { tripId: string; date?: string; zone?: string }
const Ctx = createContext<{ add: (what: Kind | "flight") => void; setInto: (i: Into | null) => void }>({ add: () => {}, setInto: () => {} });

export function AddProvider({ children }: { children: ReactNode }) {
  const { go } = useNav();
  const [what, setWhat] = useState<{ kind: Kind | "flight"; keySet: boolean } | null>(null);
  const [into, setInto] = useState<Into | null>(null);
  const add = (kind: Kind | "flight") => {
    if (kind !== "flight") { setWhat({ kind, keySet: false }); return; }
    // asked each time: the key may just have been saved in Settings
    void api<{ keySet: boolean }>("GET", "/api/settings/flights").then((s) => s.keySet, () => false).then((keySet) => setWhat({ kind, keySet }));
  };
  const close = () => setWhat(null);
  return <Ctx.Provider value={{ add, setInto }}>
    {children}
    {what?.kind === "flight" && <AddFlight keySet={what.keySet} tripId={into?.tripId} date={into?.date} onClose={close} />}
    {what && what.kind !== "flight" && <BookingForm kind={what.kind} tripId={into?.tripId} zone={into?.zone} date={into?.date} onClose={close}
      onSaved={(b) => { close(); if (!into) go(`booking/${b.id}`); }} />}
  </Ctx.Provider>;
}

/** While this screen is shown, what is added goes into this trip. */
export function useAddInto(into: Into | null) {
  const { setInto } = useContext(Ctx);
  useEffect(() => { setInto(into); return () => setInto(null); }, [into?.tripId, into?.date, into?.zone]); // eslint-disable-line react-hooks/exhaustive-deps
}

const Glyph = ({ kind }: { kind: Kind | "flight" }) => { const I = KIND[kind].icon; return <I />; };

/** "Add" with the kinds: a flight opens the flight dialog, the rest the booking form. Children: another button for it. */
export function AddMenu({ children, side }: { children?: ReactNode; side?: "top" | "bottom" }) {
  const { add } = useContext(Ctx);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>{children ?? <Button><Plus />{t("Add")}</Button>}</DropdownMenuTrigger>
    <DropdownMenuContent align={side === "top" ? "center" : "end"} side={side} sideOffset={8} className="w-48">
      <DropdownMenuItem onSelect={() => add("flight")}><Glyph kind="flight" />{t("Flight")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      {KINDS.map((k) => <DropdownMenuItem key={k} onSelect={() => add(k)}><Glyph kind={k} />{t(KIND[k].label)}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
