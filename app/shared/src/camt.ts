/**
 * CAMT.053 (ISO 20022 bank-to-customer statement) XML, as exported by ING, Rabobank,
 * ABN AMRO and most European banks. Handles versions .001.02 up to .001.08, several
 * statements per file and batch entries with several transaction details.
 */
import { XMLParser } from "fast-xml-parser";
import { parseCents } from "./money";
import type { ParsedTransaction } from "./types";

export const looksLikeCamt = (text: string) => /<\s*(\w+:)?BkToCstmrStmt[\s>]/.test(text.slice(0, 5000)) || /camt\.053/.test(text.slice(0, 2000));

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false,     // keep amounts and IBANs as text (no float conversion)
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ["Stmt", "Ntry", "TxDtls", "Bal", "Ustrd", "AddtlNtryInf", "AddtlTxInf"].includes(name),
});

type Node = Record<string, any> | undefined;
const txt = (v: unknown): string => (v === undefined || v === null ? "" : typeof v === "object" ? String((v as any)["#text"] ?? "") : String(v));
const amountOf = (amt: Node): { cents: number | null; ccy: string } => ({ cents: parseCents(txt(amt)), ccy: (amt && (amt as any)["@_Ccy"]) || "" });
const dateOf = (n: Node): string => (txt(n?.Dt) || txt(n?.DtTm)).slice(0, 10);
const nameOf = (party: Node): string => txt(party?.Nm) || txt(party?.Pty?.Nm) || "";
const ibanOf = (acct: Node): string => txt(acct?.Id?.IBAN) || txt(acct?.Id?.Othr?.Id) || "";

const BANKS: [RegExp, string][] = [[/^INGB/, "ING"], [/^RABO/, "Rabobank"], [/^ABNA/, "ABN AMRO"], [/^BUNQ/, "bunq"], [/^SNSB|^RBRB|^ASNB/, "de Volksbank"], [/^KNAB/, "Knab"], [/^TRIO/, "Triodos"], [/^REVO/, "Revolut"]];
function bankName(bic: string, iban: string): string {
  const code = bic || iban.slice(4, 8);
  for (const [rx, name] of BANKS) if (rx.test(code)) return name;
  return "CAMT.053";
}

/** Card payments often carry the shop only in the entry text: "BEA, Betaalpas   Kruidvat 7781,PAS123 …". */
function merchantFromInfo(info: string): string {
  const card = info.match(/^(?:BEA|GEA|eCom)[,\s]+(?:(?:Betaalpas|Apple Pay|Google Pay)\s+)?(.+?)(?:,\s*PAS\d*|\s{2,}|$)/i);
  if (card) return card[1].trim().slice(0, 70);
  return (info.split(/\s{2,}|,/)[0] || "").trim().slice(0, 70);
}

export function parseCamt053(xml: string): { bank: string; transactions: ParsedTransaction[] } {
  const doc = parser.parse(xml);
  const root = doc?.Document?.BkToCstmrStmt;
  if (!root) throw new Error("Not a CAMT.053 statement");
  const out: ParsedTransaction[] = [];
  let bank = "CAMT.053";
  for (const stmt of root.Stmt || []) {
    const account = ibanOf(stmt.Acct);
    const stmtCcy = txt(stmt.Acct?.Ccy) || "EUR";
    bank = bankName(txt(stmt.Acct?.Svcr?.FinInstnId?.BIC) || txt(stmt.Acct?.Svcr?.FinInstnId?.BICFI), account);
    const start = out.length;
    for (const e of stmt.Ntry || []) {
      const status = txt(e.Sts?.Cd) || txt(e.Sts);
      if (status && status !== "BOOK") continue; // only booked entries
      const debit = txt(e.CdtDbtInd) === "DBIT";
      const date = dateOf(e.BookgDt) || dateOf(e.ValDt);
      const entryInfo = (e.AddtlNtryInf || []).map(txt).join(" ");
      const details: Node[] = e.NtryDtls?.TxDtls || [];
      const parts = details.length > 1 ? details : [details[0]];
      for (const d of parts) {
        const amt = details.length > 1 ? amountOf(d?.AmtDtls?.TxAmt?.Amt || d?.Amt) : amountOf(e.Amt);
        const total = amt.cents ?? amountOf(e.Amt).cents ?? 0;
        const parties = d?.RltdPties || {};
        // the other side: who we paid (creditor) or who paid us (debtor)
        const counterparty = debit ? nameOf(parties.Cdtr) || nameOf(parties.UltmtCdtr) : nameOf(parties.Dbtr) || nameOf(parties.UltmtDbtr);
        const counterIban = debit ? ibanOf(parties.CdtrAcct) : ibanOf(parties.DbtrAcct);
        const remittance = [...(d?.RmtInf?.Ustrd || []).map(txt), txt(d?.RmtInf?.Strd?.CdtrRefInf?.Ref)].filter(Boolean).join(" ");
        const extra = (d?.AddtlTxInf || []).map(txt).join(" ");
        const description = [remittance, extra, entryInfo].filter(Boolean).join("  ").trim();
        const instd = amountOf(d?.AmtDtls?.InstdAmt?.Amt);
        const foreign = instd.ccy && instd.ccy !== (amt.ccy || stmtCcy) ? instd : null;
        out.push({
          date, amountCents: debit ? -Math.abs(total) : Math.abs(total),
          counterparty: counterparty || merchantFromInfo(entryInfo),
          description, account, counterIban, currency: amt.ccy || stmtCcy,
          foreignAmountCents: foreign ? foreign.cents : null, foreignCurrency: foreign ? foreign.ccy : null, balanceCents: null,
        });
      }
    }
    // closing booked balance belongs to the last transaction of this statement
    const clbd = (stmt.Bal || []).find((b: any) => txt(b?.Tp?.CdOrPrtry?.Cd) === "CLBD");
    if (clbd && out.length > start) {
      const c = amountOf(clbd.Amt).cents;
      if (c !== null) {
        const signed = txt(clbd.CdtDbtInd) === "DBIT" ? -Math.abs(c) : Math.abs(c);
        let lastIdx = start;
        for (let i = start; i < out.length; i++) if (out[i].date >= out[lastIdx].date) lastIdx = i;
        out[lastIdx].balanceCents = signed;
      }
    }
  }
  return { bank, transactions: out };
}
