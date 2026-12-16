/** The country dropdown's options and a country as shown, with the shared kit's flags (lib/places.ts holds the list). */
import { Flag } from "@/components/kit/flag";
import type { Option } from "@/components/kit/multi-select";
import { currentLang } from "@/lib/i18n";
import { COUNTRY_CODES, englishName, findPlace as find, nameIn, REGIONS } from "./places";

export { COUNTRY_CODES, REGIONS } from "./places";
export const findPlace = (text: string | null | undefined) => find(text, currentLang());
/** The dropdown's options: countries, then regions, each sorted by its name in the chosen language. */
export function placeOptions(): Option[] {
  const sort = (a: Option, b: Option) => a.label.localeCompare(b.label, currentLang(), { sensitivity: "base" });
  const countries = COUNTRY_CODES.map((c) => { const label = nameIn(c, currentLang()); return { value: englishName(c), label, icon: <Flag code={c} name={label} size="sm" /> }; });
  const regions = REGIONS.map(([en, pt]) => ({ value: en, label: currentLang() === "pt-PT" ? pt : en, icon: <span className="inline-block h-3 w-[18px] shrink-0" aria-hidden="true" /> }));
  return [...countries.sort(sort), ...regions.sort(sort)];
}

/** A country or region as shown: its flag where it has one, and its name in the chosen language; anything else as typed. */
export function PlaceText({ value, className }: { value: string; className?: string }) {
  const p = findPlace(value);
  if (!p) return <span className={className}>{value}</span>;
  return <span className={`inline-flex min-w-0 items-center gap-1.5 ${className ?? ""}`}>{p.code && <Flag code={p.code} name={p.label} size="sm" />}<span className="truncate">{p.label}</span></span>;
}
