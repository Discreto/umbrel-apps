/** The area an item belongs to (1.30.0): the known areas and those already used, or your own. */
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { SearchSelect } from "@/components/kit/multi-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AREAS, areaName, areaValue } from "@/lib/areas";
import { locale, t, useLang } from "@/lib/i18n";

const OWN = "\u0000own";
export function AreaField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const lang = useLang();
  const [own, setOwn] = useState(false);
  const current = areaValue(value);
  const options = useMemo(() => {
    const known = AREAS.map((a) => ({ value: a as string, label: t(a) })).sort((a, b) => a.label.localeCompare(b.label, locale()));
    return [{ value: "", label: "—" }, ...(current && !known.some((o) => o.value === current) ? [{ value: current, label: current }] : []), { value: OWN, label: t("Another area…") }, ...known];
  }, [current, lang]);
  if (own) return <div className="flex gap-2"><Input value={value} maxLength={60} autoFocus placeholder={t("e.g. {x}", { x: t("Scouts") })} onChange={(e) => onChange(e.target.value)} onBlur={() => onChange(areaValue(value, t))} aria-label={t("Area")} />
    <Button type="button" size="icon" variant="outline" className="shrink-0" title={t("Choose from the list")} aria-label={t("Choose from the list")} onClick={() => { onChange(areaValue(value, t)); setOwn(false); }}><X /></Button></div>;
  return <SearchSelect options={options} value={current ? [current] : []} onChange={(v) => { if (v[0] === OWN) { onChange(""); setOwn(true); } else onChange(v[0] ?? ""); }}
    placeholder={t("Choose an area")} searchPlaceholder={t("Search areas…")} summary={(v) => areaName(v[0] ?? "", t)} />;
}
