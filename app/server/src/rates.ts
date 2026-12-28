/** Euro exchange rates of the European Central Bank: one fixed address, no key, nothing about you is sent. Node only. */
import type { Rates } from "@finances/shared";
import { safeGet } from "./logos";

const ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

/** The daily list: <Cube time='2026-12-24'><Cube currency='USD' rate='1.17'/>…. null when it isn't that. */
export function parseEcb(xml: string): Rates | null {
  const date = xml.match(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const rates: Record<string, number> = {};
  for (const m of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d+(?:\.\d+)?)['"]/g)) { const r = Number(m[2]); if (Number.isFinite(r) && r > 0) rates[m[1]] = r; }
  return date && Object.keys(rates).length ? { date, rates } : null;
}

export async function fetchEcbRates(get: typeof safeGet = safeGet): Promise<Rates | null> {
  const r = await get(ECB);
  return r ? parseEcb(new TextDecoder().decode(r.bytes)) : null;
}
