/**
 * Read bank export files into a common format, with amounts in integer cents.
 *
 * Recognised automatically: CAMT.053 XML (any bank), ING CSV (Dutch and English headers),
 * Rabobank CSV, ABN AMRO TXT/TAB, Revolut CSV. Other CSVs are read by recognising column
 * names; when that fails the caller gets the columns back so the user can map them.
 */
import { parseCamt053, looksLikeCamt } from "./camt";
import { stripAccents } from "./countries";
import { parseCents } from "./money";
import type { ColumnMapping, ParsedTransaction } from "./types";

export class NeedsMapping extends Error {
  constructor(public columns: string[], public sample: string[][], public headerRow = 0) {
    super("Could not recognise the columns in this file");
  }
}
export class ImportError extends Error {}

// ---------------------------------------------------------------- text helpers

/** Decode bytes as UTF-8, falling back to Windows-1252 (common for older Dutch exports). */
export function decodeBytes(bytes: Uint8Array): string {
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes(String.fromCharCode(0xfffd))) text = new TextDecoder("windows-1252").decode(bytes);
  return text.replace(/^﻿/, "");
}

export function parseCsv(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function sniffRows(text: string): string[][] {
  const first = text.split(/\r?\n/).slice(0, 20).join("\n");
  const counts = [";", ",", "\t", "|"].map((d) => [d, first.split(d).length - 1] as const).sort((a, b) => b[1] - a[1]);
  return parseCsv(text, counts[0][0]);
}

const key = (n: string) => stripAccents(String(n)).toLowerCase().replace(/[^a-z0-9]/g, "");

function find(keys: string[], aliases: string[]): number | null {
  for (const a of aliases) { const i = keys.indexOf(a); if (i >= 0) return i; }
  for (const a of aliases) if (a.length >= 4) { const i = keys.findIndex((h) => h.startsWith(a)); if (i >= 0) return i; }
  return null;
}

// ---------------------------------------------------------------- dates

type DateFormat = [RegExp, number, number, number];
const DATE_FORMATS: DateFormat[] = [
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, 1, 2, 3], [/^(\d{4})(\d{2})(\d{2})$/, 1, 2, 3], [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, 3, 2, 1],
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 3, 2, 1], [/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, 3, 2, 1], [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, 1, 2, 3],
  [/^(\d{1,2})-(\d{1,2})-(\d{2})$/, 3, 2, 1], [/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, 3, 2, 1], [/^(\d{1,2})\.(\d{1,2})\.(\d{2})$/, 3, 2, 1],
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 3, 1, 2], // month-first, only if day-first doesn't fit every row
];
const datePart = (s: string) => String(s).trim().split(/[ T]/)[0];

export function tryDate(s: string, fmt: DateFormat): string | null {
  const m = datePart(s).match(fmt[0]);
  if (!m) return null;
  let y = +m[fmt[1]];
  const mo = +m[fmt[2]], d = +m[fmt[3]];
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function pickDateFormat(values: string[]): DateFormat | null {
  const samples = values.filter((v) => v !== undefined && String(v).trim() !== "").slice(0, 200);
  if (!samples.length) return null;
  return DATE_FORMATS.find((f) => samples.every((s) => tryDate(s, f))) || null;
}

// ---------------------------------------------------------------- common row builder

function txn(date: string, amountCents: number, counterparty = "", description = "", account = "", counterIban = "",
  currency = "EUR", foreignAmountCents: number | null = null, foreignCurrency: string | null = null, balanceCents: number | null = null): ParsedTransaction {
  currency = (currency || "EUR").trim().toUpperCase() || "EUR";
  return {
    date, amountCents, counterparty: (counterparty || "").trim(),
    description: (description || "").trim().replace(/\s{3,}/g, "  "),
    account: (account || "").trim(), counterIban: (counterIban || "").trim(), currency,
    foreignAmountCents, foreignCurrency: foreignCurrency && foreignCurrency !== currency ? foreignCurrency : null, balanceCents,
  };
}

function foreignFromText(t: string): [number | null, string | null] {
  const m = (t || "").match(/Valuta:\s*([\d.,]+)\s*([A-Z]{3})/i);
  return m && m[2].toUpperCase() !== "EUR" ? [parseCents(m[1]), m[2].toUpperCase()] : [null, null];
}

// ---------------------------------------------------------------- bank formats

export function parseIng(header: string[], rows: string[][]): ParsedTransaction[] {
  const h = header.map(key), i = (...n: string[]) => find(h, n);
  const cDate = i("datum", "date")!, cName = i("naamomschrijving", "namedescription")!, cAcc = i("rekening", "account")!;
  const cCp = i("tegenrekening", "counterparty"), cSign = i("afbij", "debitcredit")!, cAmt = i("bedrageur", "amounteur", "bedrag", "amount")!;
  const cType = i("mutatiesoort", "transactiontype"), cNote = i("mededelingen", "notifications"), cBal = i("saldonamutatie", "resultingbalance");
  const fmt = pickDateFormat(rows.map((r) => r[cDate]));
  if (!fmt) throw new ImportError("Couldn't read the dates in this ING file.");
  return rows.map((r) => {
    let amount = parseCents(r[cAmt]) ?? 0;
    if (["af", "debit"].includes((r[cSign] || "").trim().toLowerCase())) amount = -Math.abs(amount);
    const note = cNote !== null ? r[cNote] || "" : "";
    const [fa, fc] = foreignFromText(note);
    return txn(tryDate(r[cDate], fmt)!, amount, r[cName], `${cType !== null ? r[cType] : ""}  ${note}`.trim(), r[cAcc],
      cCp !== null ? r[cCp] : "", "EUR", fa, fc, cBal !== null ? parseCents(r[cBal]) : null);
  });
}

export function parseRabobank(header: string[], rows: string[][]): ParsedTransaction[] {
  const h = header.map(key), i = (...n: string[]) => find(h, n);
  const cAcc = i("ibanbban")!, cCur = i("munt"), cDate = i("datum")!, cAmt = i("bedrag")!, cCpIban = i("tegenrekeningibanbban"), cName = i("naamtegenpartij");
  const cDesc = [i("omschrijving1"), i("omschrijving2"), i("omschrijving3")].filter((x): x is number => x !== null);
  const cFa = i("oorsprbedrag"), cFc = i("oorsprmunt"), cBal = i("saldonatrn");
  const fmt = pickDateFormat(rows.map((r) => r[cDate]));
  if (!fmt) throw new ImportError("Couldn't read the dates in this Rabobank file.");
  return rows.map((r) => {
    const desc = cDesc.map((x) => r[x]).filter((x) => x && x.trim()).join(" ");
    const fc = cFc !== null && (r[cFc] || "").trim() ? r[cFc].trim().toUpperCase() : null;
    return txn(tryDate(r[cDate], fmt)!, parseCents(r[cAmt]) ?? 0, cName !== null ? r[cName] : "", desc, r[cAcc], cCpIban !== null ? r[cCpIban] : "",
      cCur !== null ? r[cCur] : "EUR", cFa !== null ? parseCents(r[cFa]) : null, fc, cBal !== null ? parseCents(r[cBal]) : null);
  });
}

function abnDescription(desc: string): [string, string] {
  let name = "", iban = "", m: RegExpMatchArray | null;
  if ((m = desc.match(/\/NAME\/([^/]+)\//))) name = m[1];
  if ((m = desc.match(/\/IBAN\/([A-Z0-9]+)\//))) iban = m[1];
  if (!name && (m = desc.match(/(?:Naam|Name):\s*(.+?)\s{2,}/))) name = m[1];
  if (!name && /^(BEA|GEA|eCom)/.test(desc)) { const parts = desc.split(/\s{2,}/); if (parts.length > 1) name = parts[1].split(",PAS")[0]; }
  if (!iban && (m = desc.match(/IBAN:\s*([A-Z]{2}\d{2}[A-Z0-9]+)/))) iban = m[1];
  return [name.trim(), iban];
}

/** ABN AMRO .TAB/.TXT: no header; account, currency, date, start balance, end balance, value date, amount, description. */
export function parseAbn(rows: string[][]): ParsedTransaction[] {
  const fmt = pickDateFormat(rows.map((r) => r[2]));
  if (!fmt) throw new ImportError("Couldn't read the dates in this ABN AMRO file.");
  return rows.map((r) => {
    const desc = r[7] || "";
    const [name, iban] = abnDescription(desc);
    const [fa, fc] = foreignFromText(desc);
    return txn(tryDate(r[2], fmt)!, parseCents(r[6]) ?? 0, name, desc, r[0], iban, r[1] || "EUR", fa, fc, parseCents(r[4]));
  });
}

const DATE_ALIASES = ["date", "datum", "data", "fecha", "bookingdate", "boekdatum", "transactiondate", "completeddate", "startedate", "starteddate", "datamovimento", "datamov", "datalancamento", "datavalor", "valuedate", "rentedatum"];
const AMOUNT_ALIASES = ["amount", "bedrag", "bedrageur", "amounteur", "montante", "valor", "importe", "betrag", "transactionamount", "montanteeur"];
const DEBIT_ALIASES = ["debit", "debito", "af", "uitgaven", "moneyout", "paidout", "withdrawal", "debet"];
const CREDIT_ALIASES = ["credit", "credito", "bij", "inkomsten", "moneyin", "paidin", "deposit"];
const DESC_ALIASES = ["description", "omschrijving", "descricao", "descripcion", "memo", "details", "mededelingen", "narrative", "reference", "concepto", "verwendungszweck"];
const NAME_ALIASES = ["payee", "name", "naam", "naamtegenpartij", "counterparty", "merchant", "beneficiary", "tegenpartij", "naamomschrijving"];
const CURRENCY_ALIASES = ["currency", "munt", "valuta", "moeda", "divisa"];
const ACCOUNT_ALIASES = ["account", "rekening", "iban", "conta"];
const BALANCE_ALIASES = ["balance", "saldo", "saldonamutatie", "saldonatrn", "resultingbalance", "saldodisponivel", "saldocontabilistico", "runningbalance"];

function findHeader(rows: string[][]): number | null {
  for (let i = 0; i < Math.min(25, rows.length); i++) {
    const k = rows[i].map(key);
    if (find(k, DATE_ALIASES) !== null && (find(k, AMOUNT_ALIASES) !== null || find(k, DEBIT_ALIASES) !== null)) return i;
  }
  return null;
}

/** Any CSV: columns recognised by name, or given by the user in `mapping`. */
export function parseGeneric(header: string[], rows: string[][], mapping?: ColumnMapping | null): ParsedTransaction[] {
  const h = header.map(key);
  let cDate: number | null, cAmt: number | null, cDebit: number | null, cCredit: number | null, cDesc: number | null, cName: number | null,
    cCur: number | null, cAcc: number | null = null, cState: number | null = null, cFee: number | null = null, cBal: number | null = null;
  if (mapping) {
    const col = (k: keyof ColumnMapping) => { const v = mapping[k]; return typeof v === "string" && header.includes(v) ? header.indexOf(v) : null; };
    [cDate, cAmt, cDebit, cCredit, cDesc, cName, cCur] = (["date", "amount", "debit", "credit", "description", "counterparty", "currency"] as const).map(col);
  } else {
    cDate = find(h, DATE_ALIASES); cAmt = find(h, AMOUNT_ALIASES); cDebit = find(h, DEBIT_ALIASES); cCredit = find(h, CREDIT_ALIASES);
    cDesc = find(h, DESC_ALIASES); cName = find(h, NAME_ALIASES); cCur = find(h, CURRENCY_ALIASES); cAcc = find(h, ACCOUNT_ALIASES);
    cState = find(h, ["state", "status"]); cFee = find(h, ["fee"]); cBal = find(h, BALANCE_ALIASES);
    if (cName === cDesc) cName = null;
  }
  if (cDate === null || (cAmt === null && cDebit === null && cCredit === null)) throw new NeedsMapping(header, rows.slice(0, 5));
  const fmt = pickDateFormat(rows.map((r) => r[cDate!]));
  if (!fmt) throw new NeedsMapping(header, rows.slice(0, 5));
  const out: ParsedTransaction[] = [];
  for (const r0 of rows) {
    const r = [...r0]; while (r.length < header.length) r.push("");
    if (cState !== null && ["REVERTED", "DECLINED", "FAILED"].includes(String(r[cState]).trim().toUpperCase())) continue;
    if (!String(r[cDate]).trim()) continue;
    let amount: number | null;
    if (cAmt !== null) amount = parseCents(r[cAmt]);
    else {
      const d = cDebit !== null ? parseCents(r[cDebit]) : null, c = cCredit !== null ? parseCents(r[cCredit]) : null;
      amount = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
    }
    if (amount === null) continue;
    if (cFee !== null) amount -= Math.abs(parseCents(r[cFee]) ?? 0); // Revolut charges the fee on top
    const desc = cDesc !== null ? String(r[cDesc]) : "", name = cName !== null ? String(r[cName]) : "";
    const cur = cCur !== null && String(r[cCur]).trim() ? String(r[cCur]).trim().toUpperCase() : "EUR";
    const [fa, fc] = foreignFromText(desc);
    const date = tryDate(r[cDate], fmt);
    if (!date) continue;
    out.push(txn(date, amount, name || desc.slice(0, 60), desc, cAcc !== null ? String(r[cAcc]) : "", "", cur,
      fc ? fa : cur !== "EUR" ? amount : null, fc || (cur !== "EUR" ? cur : null), cBal !== null ? parseCents(r[cBal]) : null));
  }
  return out;
}

// ---------------------------------------------------------------- entry point

export interface ParseResult { bank: string; transactions: ParsedTransaction[] }

/** Parse an uploaded file. Throws NeedsMapping (ask the user for columns) or ImportError. */
export function parseBankFile(filename: string, bytes: Uint8Array, mapping?: ColumnMapping | null): ParseResult {
  const name = filename.toLowerCase();
  if (/\.(xlsx|xlsm|xls)$/.test(name)) throw new ImportError("Excel files aren't supported. Please download a CSV or CAMT.053 (XML) export from your bank.");
  const text = decodeBytes(bytes);
  if (looksLikeCamt(text)) {
    const { bank, transactions } = parseCamt053(text);
    if (!transactions.length) throw new ImportError("No transactions found in this CAMT.053 file.");
    return { bank, transactions };
  }
  const rows = sniffRows(text);
  if (!rows.length) throw new ImportError("The file is empty.");
  const first = rows[0];
  if (first.length >= 8 && /^\d{6,}$/.test(String(first[0]).trim()) && /^\d{8}$/.test(String(first[2]).trim())) return { bank: "ABN AMRO", transactions: parseAbn(rows) };
  const withRow = <T>(idx: number, fn: () => T): T => {
    try { return fn(); } catch (e) { if (e instanceof NeedsMapping) e.headerRow = idx; throw e; }
  };
  if (mapping) {
    const idx = Number(mapping.header_row || 0);
    return { bank: "Custom mapping", transactions: withRow(idx, () => parseGeneric(rows[idx].map(String), rows.slice(idx + 1), mapping)) };
  }
  const keys = first.map(key);
  if (keys.includes("naamomschrijving") || keys.includes("namedescription")) return { bank: "ING", transactions: parseIng(first, rows.slice(1)) };
  if (keys.includes("ibanbban") && keys.includes("volgnr")) return { bank: "Rabobank", transactions: parseRabobank(first, rows.slice(1)) };
  if (keys.includes("completeddate") && keys.includes("product")) return { bank: "Revolut", transactions: parseGeneric(first, rows.slice(1)) };
  const idx = findHeader(rows);
  if (idx === null) {
    let w = 0;
    for (let i = 0; i < Math.min(25, rows.length); i++) if (rows[i].length > rows[w].length) w = i;
    throw new NeedsMapping(rows[w].map(String), rows.slice(w + 1, w + 6), w);
  }
  return { bank: "CSV", transactions: withRow(idx, () => parseGeneric(rows[idx].map(String), rows.slice(idx + 1))) };
}
