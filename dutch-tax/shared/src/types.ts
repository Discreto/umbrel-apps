/** Data shapes shared by the server, the web app and the tests. */
import type { YearRecord } from "./tax";
import type { IncomeYear } from "./income";

export interface SavedState {
  version?: number;
  cur: number | null;
  onboarded: boolean;
  name?: string;
  years: Record<string, YearRecord>;
  income?: Record<string, IncomeYear>;
}
export interface PublicSettings { hasKey: boolean; keyHint: string; model: string; canExtract: boolean; /** the key is added and changed in the host's MyKeys app, not here */ managed?: boolean }
export interface Extracted { document_type?: string; tax_year?: number | null; notes?: string; fields?: Record<string, number | null> }
export interface FileEntry { id: string; name: string; type: string; size: number; added: string; year: number | null; extracted: Extracted | null; applied?: number | null }
