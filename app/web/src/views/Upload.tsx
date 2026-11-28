import type { ImportRecord } from "@finances/shared";
import { ChevronDown, CircleAlert, CircleCheck, FileUp, Loader2, Settings2, TableProperties } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton, Field, FormGrid, PageHeader, Section } from "@/components/finance";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Result =
  | { kind: "busy"; file: File }
  | { kind: "ok"; file: File; bank: string; added: number; skipped: number; from: string; to: string; uncategorized: number; accounts: { account: string; name: string }[] }
  | { kind: "error"; file: File; message: string }
  | { kind: "mapping"; file: File; columns: string[]; headerRow: number; sample: string[][] };

export default function Upload() {
  const { reload } = useData();
  const { go } = useNav();
  const toast = useToast();
  const [history, setHistory] = useState<ImportRecord[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [account, setAccount] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const loadHistory = () => api<ImportRecord[]>("/imports").then(setHistory);
  useEffect(() => { loadHistory(); }, []);

  async function handle(files: File[], mapping?: Record<string, unknown>) {
    for (const file of files) {
      setResults((r) => [{ kind: "busy", file }, ...r.filter((x) => x.file !== file)]);
      const form = new FormData();
      form.append("file", file);
      form.append("account", account);
      if (mapping) form.append("mapping", JSON.stringify(mapping));
      let res: Result;
      try {
        const r = await api("/import", { method: "POST", body: form });
        res = r.needsMapping ? { kind: "mapping", file, columns: r.columns, headerRow: r.headerRow, sample: r.sample } : { kind: "ok", file, ...r };
      } catch (e) { res = { kind: "error", file, message: (e as Error).message }; }
      setResults((r) => r.map((x) => (x.file === file ? res : x)));
    }
    await reload();
    loadHistory();
  }

  return (
    <>
      <PageHeader title="Upload bank files" description="Export your transactions from your bank's website or app and drop the file here. Uploading the same period twice is safe: duplicates are skipped." />
      <div className="flex flex-col gap-4">
        <Card><CardContent className="flex flex-col gap-4">
          <label className={cn("drop flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors hover:bg-accent/40", over && "border-primary bg-accent/60")}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); handle([...e.dataTransfer.files]); }}>
            <span className="flex size-12 items-center justify-center rounded-full bg-muted"><FileUp className="size-6 text-muted-foreground" /></span>
            <div className="text-base font-medium">Choose files or drop them here</div>
            <div className="text-sm text-muted-foreground">CAMT.053 (XML), CSV or TXT · ING, Rabobank, ABN AMRO, Revolut and most other banks</div>
            <input ref={input} type="file" multiple accept=".xml,.csv,.txt,.tab,.053,text/csv,text/xml,application/xml" hidden onChange={(e) => { handle([...(e.target.files || [])]); e.target.value = ""; }} />
          </label>
          <Collapsible className="group/opt">
            <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="-ml-2"><Settings2 />Options<ChevronDown className="transition-transform group-data-[state=open]/opt:rotate-180" /></Button></CollapsibleTrigger>
            <CollapsibleContent className="pt-3"><FormGrid>
              <Field label="Account name (only for files without an account number, e.g. Revolut)" className="sm:col-span-2">
                <Input type="text" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="e.g. Revolut" /></Field>
            </FormGrid></CollapsibleContent>
          </Collapsible>
          {results.length > 0 && <div className="flex flex-col divide-y rounded-lg border">{results.map((r, i) => <ResultRow key={i} r={r} onMap={(m) => handle([r.file], m)} onCategorize={() => go("transactions", { category: "none" })} />)}</div>}
        </CardContent></Card>
        <Section title="Where do I find the export?">
          <ul className="ml-5 list-disc space-y-1.5 text-sm text-muted-foreground [&_b]:text-foreground">
            <li><b>ING</b>: Mijn ING → Af- en bijschrijvingen downloaden → <b>CAMT.053</b> (best) or "Kommagescheiden CSV".</li>
            <li><b>Rabobank</b>: Rabo Internetbankieren → Rekeningen → Download transacties → <b>CAMT.053</b> or CSV.</li>
            <li><b>ABN AMRO</b>: Internet Banking → Bij- en afschrijvingen downloaden → <b>CAMT.053</b> or TXT.</li>
            <li><b>Revolut</b>: Account → Statement → CSV.</li>
            <li><b>Other banks</b> (e.g. Portuguese banks): any CSV. If the columns aren't recognised you can pick them yourself.</li>
          </ul>
        </Section>
        <Section title="Upload history">
          {history.length ? <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader className="bg-container-inset"><TableRow><TableHead>File</TableHead><TableHead>Bank</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Added</TableHead><TableHead className="text-right">Skipped</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{history.map((h) => <TableRow key={h.id}><TableCell className="font-medium">{h.filename}</TableCell><TableCell><Badge variant="secondary">{h.bank}</Badge></TableCell>
              <TableCell className="text-muted-foreground">{h.importedAt.slice(0, 16)}</TableCell><TableCell className="text-right tabular-nums">{h.added}</TableCell><TableCell className="text-right tabular-nums">{h.skipped}</TableCell>
              <TableCell className="text-right"><ConfirmButton confirmText="Click again to remove" onConfirm={async () => { await api(`/imports/${h.id}`, { method: "DELETE" }); toast("Upload removed with its transactions"); await reload(); loadHistory(); }}>Remove</ConfirmButton></TableCell></TableRow>)}</TableBody>
          </Table></div> : <p className="text-sm text-muted-foreground">Nothing uploaded yet.</p>}
        </Section>
      </div>
    </>
  );
}

function ResultRow({ r, onMap, onCategorize }: { r: Result; onMap: (m: Record<string, unknown>) => void; onCategorize: () => void }) {
  const wrap = "result flex items-start gap-3 p-4";
  if (r.kind === "busy") return <div className={wrap}><Loader2 className="mt-0.5 size-5 animate-spin text-muted-foreground" /><div><div className="font-medium">{r.file.name}</div><div className="text-sm text-muted-foreground">Reading…</div></div></div>;
  if (r.kind === "error") return <div className={wrap}><CircleAlert className="mt-0.5 size-5 text-destructive" /><div><div className="font-medium">{r.file.name}</div><div className="text-sm text-destructive">{r.message}</div></div></div>;
  if (r.kind === "ok") return <div className={wrap}><CircleCheck className="mt-0.5 size-5 text-positive" /><div className="min-w-0 flex-1 space-y-1"><div className="flex flex-wrap items-center gap-2 font-medium">{r.file.name} <Badge variant="secondary">{r.bank}</Badge></div>
    <div className="text-sm text-muted-foreground">{r.added} new transactions{r.skipped ? `, ${r.skipped} already known` : ""} · {dateLabel(r.from)} – {dateLabel(r.to)}</div>
    {r.uncategorized > 0 && <div className="text-sm">{r.uncategorized} need a category · <a className="font-medium underline underline-offset-4" href="#transactions" onClick={(e) => { e.preventDefault(); onCategorize(); }}>categorize now</a></div>}
    {r.accounts?.length > 0 && <AccountNames accounts={r.accounts} />}</div></div>;
  return <Mapping r={r} onMap={onMap} />;
}

/** Right after an upload: give each account in the file a name you'll recognise (and say what kind it is). */
function AccountNames({ accounts }: { accounts: { account: string; name: string }[] }) {
  const toast = useToast();
  const { reload } = useData();
  const [rows, setRows] = useState(() => accounts.map((a) => ({ ...a, value: a.name, kind: a.account.toLowerCase().includes("spaar") ? "savings" : "bank", saved: !!a.name })));
  const unnamed = rows.filter((r) => !r.saved).length;
  return <div className="account-names mt-2 flex flex-col gap-2 rounded-lg bg-container-inset p-3">
    <div className="text-sm font-medium">{unnamed ? `Name ${unnamed === 1 ? "this account" : "these accounts"}` : "Accounts in this file"}</div>
    {unnamed > 0 && <p className="text-xs text-muted-foreground">The name shows in the accounts list, net worth and the tax figures. You can change it later under Settings.</p>}
    {rows.map((r, i) => <form key={r.account} className="flex flex-wrap items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!r.value.trim()) return toast("Type a name, e.g. Joint account", true);
      try {
        await api("/accounts", { method: "PUT", json: { account: r.account, name: r.value.trim().slice(0, 60), kind: r.kind } });
        setRows((x) => x.map((y, j) => (j === i ? { ...y, saved: true, name: y.value.trim() } : y)));
        toast("Account named"); reload(); window.dispatchEvent(new Event("accounts-changed"));
      } catch (err) { toast((err as Error).message, true); }
    }}>
      <span className="w-full truncate font-mono text-xs text-muted-foreground sm:w-48">{r.account}</span>
      {r.saved ? <span className="flex items-center gap-1.5 text-sm font-medium"><CircleCheck className="size-4 text-positive" />{r.name}
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setRows((x) => x.map((y, j) => (j === i ? { ...y, saved: false } : y)))}>Rename</Button></span>
        : <>
          <Input className="h-8 w-48" value={r.value} placeholder="e.g. Joint account" maxLength={60} aria-label={`Name for ${r.account}`} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
          <NativeSelect size="sm" value={r.kind} aria-label="Type of account" onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, kind: e.target.value } : y)))}>
            <NativeSelectOption value="bank">Current account</NativeSelectOption><NativeSelectOption value="savings">Savings</NativeSelectOption>
            <NativeSelectOption value="investment">Investments</NativeSelectOption><NativeSelectOption value="other">Other</NativeSelectOption></NativeSelect>
          <Button type="submit" size="sm">Save</Button></>}
    </form>)}
  </div>;
}

function Mapping({ r, onMap }: { r: Extract<Result, { kind: "mapping" }>; onMap: (m: Record<string, unknown>) => void }) {
  const toast = useToast();
  const [m, setM] = useState<Record<string, string>>({});
  const sel = (k: string, label: string, none: string) => <Field label={label}><NativeSelect value={m[k] || ""} onChange={(e) => setM({ ...m, [k]: e.target.value })}>
    <NativeSelectOption value="">{none}</NativeSelectOption>{r.columns.map((c) => <NativeSelectOption key={c}>{c}</NativeSelectOption>)}</NativeSelect></Field>;
  return <div className="result mapping flex items-start gap-3 p-4"><TableProperties className="mt-0.5 size-5 text-amber-500" /><div className="min-w-0 flex-1 space-y-4">
    <div><span className="font-medium">{r.file.name}</span>: I couldn't recognise the columns. Which column is which?</div>
    <FormGrid>
      {sel("date", "Date", "Choose…")}{sel("amount", "Amount (+/−)", "— or use debit/credit —")}{sel("debit", "Debit (money out)", "—")}
      {sel("credit", "Credit (money in)", "—")}{sel("description", "Description", "—")}{sel("counterparty", "Name / payee", "—")}
    </FormGrid>
    <div className="overflow-x-auto rounded-lg border"><Table>
      <TableHeader className="bg-container-inset"><TableRow>{r.columns.map((c) => <TableHead key={c} className="normal-case">{c}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{r.sample.map((row, i) => <TableRow key={i}>{row.map((c, j) => <TableCell key={j}>{c}</TableCell>)}</TableRow>)}</TableBody></Table></div>
    <Button onClick={() => {
      if (!m.date || !(m.amount || m.debit || m.credit)) return toast("Pick at least a date and an amount column", true);
      onMap({ header_row: r.headerRow, ...m });
    }}>Import with these columns</Button>
  </div></div>;
}
