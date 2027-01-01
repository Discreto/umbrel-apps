import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { t } from "@/lib/i18n";
import { INSTRUMENTS, LABEL, type Instrument } from "@/lib/instruments";

export const InstrumentSelect = ({ value, onChange }: { value: Instrument; onChange: (i: Instrument) => void }) =>
  <NativeSelect size="sm" aria-label={t("Instrument")} value={value} onChange={(e) => onChange(e.target.value as Instrument)}>{INSTRUMENTS.map((i) => <NativeSelectOption key={i} value={i}>{t(LABEL[i])}</NativeSelectOption>)}</NativeSelect>;
/** Some instruments, or all of them. */
export function InstrumentChips({ value, onChange }: { value: Instrument[]; onChange: (v: Instrument[]) => void }) {
  return <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Chords for")}>{INSTRUMENTS.map((i) => { const on = value.includes(i); return <button key={i} type="button" aria-pressed={on}
    onClick={() => onChange(INSTRUMENTS.filter((x) => (x === i ? !on : value.includes(x))))} className={`rounded-full border px-3 py-1.5 text-sm whitespace-nowrap transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}>{t(LABEL[i])}</button>; })}</div>;
}
