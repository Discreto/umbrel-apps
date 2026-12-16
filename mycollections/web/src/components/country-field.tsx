/**
 * "Country or region" as a searchable dropdown (1.13.0): every country with its flag, then regions and former
 * countries. The item keeps the English name; a value typed before that isn't in the list stays as it is, at the top.
 */
import { useMemo } from "react";
import { SearchSelect } from "@/components/kit/multi-select";
import { findPlace, placeOptions } from "@/lib/countries";
import { t, useLang } from "@/lib/i18n";

export function CountryField({ id, value, onChange, disabled }: { id?: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const lang = useLang();
  const known = findPlace(value);
  const current = known ? known.english : value.trim();
  const options = useMemo(() => {
    const all = placeOptions();
    const own = current && !all.some((o) => o.value === current) ? [{ value: current, label: current }] : [];
    return [{ value: "", label: "—" }, ...own, ...all];
  }, [current, lang]);
  return <SearchSelect id={id} options={options} value={current ? [current] : []} onChange={(v) => onChange(v[0] ?? "")} disabled={disabled}
    placeholder={t("Choose a country or region")} searchPlaceholder={t("Search countries and regions…")} />;
}
