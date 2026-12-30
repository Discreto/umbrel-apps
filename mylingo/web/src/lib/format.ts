/** Dates arrive as milliseconds since 1970 from the API; month names follow the chosen language. */
import { monthShort } from "./i18n";

export function fmtDate(ms: number | null | undefined): string {
  if (!ms) return "–";
  const d = new Date(ms);
  return `${d.getDate()} ${monthShort(d.getMonth())} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function dayLabel(ms: number | null | undefined): string {
  if (!ms) return "–";
  const d = new Date(ms);
  return `${d.getDate()} ${monthShort(d.getMonth())} ${d.getFullYear()}`;
}
