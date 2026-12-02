import { Eye, FileText, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { YEARS, compSum, eur, num, type FileEntry, type Person, type YearRecord } from "@tax/shared";
import { fileUrl, filesApi, uploadFile } from "@/lib/api";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";
import { PageHeader } from "@/components/tax";
import { cn } from "@/lib/utils";
import { AiCountdown } from "@/components/kit/ai-countdown";

/** How long reading a document with Claude usually takes, from the last runs in this browser (seconds). */
const TIMING_KEY = "dutch-tax.extract-seconds";
const usualSeconds = (): number => {
  try {
    const xs = (JSON.parse(localStorage.getItem(TIMING_KEY) ?? "[]") as unknown[]).filter((x): x is number => typeof x === "number" && x > 0).sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)]! : 25;
  } catch { return 25; }
};
const rememberSeconds = (s: number) => {
  try { const xs = JSON.parse(localStorage.getItem(TIMING_KEY) ?? "[]") as number[]; localStorage.setItem(TIMING_KEY, JSON.stringify([...(Array.isArray(xs) ? xs : []), Math.round(s)].slice(-8))); } catch { /* a per-browser convenience only */ }
};

const FIELDS: [string, string, string][] = [
  ["bank_balance", "Bank and savings", "bank"], ["other_assets", "Investments, other assets", "other"], ["debts", "Box 3 debts", "debt"],
  ["interest_received", "Interest received", "c.int"], ["dividends", "Dividends", "c.div"], ["value_change", "Value change", "c.chg"],
  ["rental_income", "Rent and other income", "c.rent"], ["costs", "Costs", "c.cost"], ["interest_paid", "Interest paid on debts", "c.dint"],
  ["box3_tax_assessed", "Box 3 tax on assessment", "paid"],
  ["wage", "Wages", "i.wage"], ["benefits", "Benefits and pension", "i.benefits"], ["wage_tax_withheld", "Wage tax withheld", "i.wageTax"],
  ["woz_value", "WOZ value", "i.woz"], ["mortgage_interest", "Mortgage interest", "i.interest"], ["dividend_tax_withheld", "Dividend tax withheld", "i.divTax"],
  ["gifts", "Gifts", "i.gifts"], ["medical_costs", "Medical costs", "i.medical"], ["total_tax_assessed", "Tax after credits on assessment", "i.assessed"],
];
const REPLACE = new Set(["i.woz", "i.assessed"]);
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} kB`);

export default function Documents() {
  const store = useData();
  const { go } = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const [over, setOver] = useState(false);
  const [filter, setFilter] = useState<"all" | number>("all");
  const input = useRef<HTMLInputElement>(null);
  const put = (f: FileEntry) => store.setFiles((fs) => fs.map((x) => (x.id === f.id ? f : x)));

  const extract = async (f: FileEntry) => {
    setBusy((b) => ({ ...b, [f.id]: "Reading with Claude…" })); setErr((e) => ({ ...e, [f.id]: "" }));
    const t0 = Date.now();
    try { put(await filesApi.extract(f.id)); rememberSeconds((Date.now() - t0) / 1000); } catch (e) { setErr((x) => ({ ...x, [f.id]: (e as Error).message })); }
    setBusy((b) => ({ ...b, [f.id]: "" }));
  };
  const take = async (list: File[]) => {
    for (const file of list) {
      try {
        const f = await uploadFile(file);
        store.setFiles((fs) => [f, ...fs]);
        toast(`${file.name} stored`);
        if (store.settings.hasKey) extract(f);
      } catch (e) { toast(`${file.name}: ${(e as Error).message}`, true); }
    }
  };

  const apply = async (f: FileEntry, y: number, who: "me" | "partner" = "me") => {
    const fl = f.extracted?.fields || {};
    if (store.example) store.showExample(false);
    const ip: Partial<Person> = {}, cur = store.recIncome(y)[who];
    for (const [k, , dest] of FIELDS) {
      const v = fl[k]; if (typeof v !== "number" || !dest.startsWith("i.")) continue;
      const key = dest.slice(2) as keyof Person;
      (ip as Record<string, string>)[key] = String(REPLACE.has(dest) ? v : (num(cur[key] as string) || 0) + v);
    }
    if (Object.keys(ip).length) store.setPerson(y, who, ip);
    if (!FIELDS.some(([k, , dest]) => !dest.startsWith("i.") && typeof fl[k] === "number")) { put(await filesApi.patch(f.id, { year: y, applied: y })); store.setCur(y); return; }
    store.setRec(y, (r) => {
      const n: YearRecord = { ...r, c: { ...r.c } };
      for (const [k, , dest] of FIELDS) {
        const v = fl[k]; if (typeof v !== "number") continue;
        if (dest.startsWith("i.")) continue;
        if (dest === "paid") n.paid = String(v);
        else if (dest.startsWith("c.")) { const kk = dest.slice(2) as keyof YearRecord["c"]; n.c[kk] = String((num(n.c[kk]) || 0) + v); }
        else { const key = dest as "bank" | "other" | "debt"; n[key] = String((num(n[key]) || 0) + v); }
      }
      const s = compSum(n); if (s !== null) n.act = String(s);
      return n;
    });
    put(await filesApi.patch(f.id, { year: y, applied: y }));
    store.setCur(y);
    toast(`Figures added to tax year ${y}`);
  };
  const remove = async (f: FileEntry) => { await filesApi.remove(f.id); store.setFiles((fs) => fs.filter((x) => x.id !== f.id)); toast(`${f.name} deleted`); };
  const shown = store.files.filter((f) => filter === "all" || f.year === filter);

  return (
    <div className="grid gap-6">
      <PageHeader title="Documents" description="Your statements and assessments, stored on your Umbrel and sorted by tax year." />
      <Card>
        <CardHeader>
          <CardTitle>Upload</CardTitle>
          <CardDescription>{store.settings.hasKey ? "Each file is read by Claude using your API key; you check the figures and add them to a year." : "Files are stored and listed per year. To have figures read automatically, add an Anthropic API key in Settings."}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <button type="button" onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take([...e.dataTransfer.files]); }}
            className={cn("flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", over ? "border-primary bg-primary/5" : "hover:bg-accent/50")}>
            <Upload className="text-muted-foreground size-6" /><span className="font-medium">Drop files here or click to choose</span><span className="text-muted-foreground text-xs">PDF, image, CSV or text · up to 25 MB each</span>
          </button>
          <input ref={input} type="file" multiple accept=".pdf,.csv,.txt,image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { take([...(e.target.files || [])]); e.target.value = ""; }} />
          {!store.settings.hasKey && <Button variant="link" className="w-fit px-0" onClick={() => go("settings")}><Sparkles />Set up automatic reading</Button>}
        </CardContent>
      </Card>

      <div className="segmented max-w-full overflow-x-auto" role="tablist" aria-label="Show documents for">
        {(["all", ...YEARS] as const).map((v) => <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>{v === "all" ? "All" : v}</button>)}
      </div>

      {shown.length === 0 && <p className="text-muted-foreground text-sm">No documents {filter === "all" ? "yet" : `for ${filter}`}.</p>}
      <div className="grid gap-4">
        {shown.map((f) => {
          const fl = f.extracted?.fields || {};
          const found = FIELDS.filter(([k]) => typeof fl[k] === "number");
          return <DocCard key={f.id} f={f} found={found} fl={fl} busy={busy[f.id]} err={err[f.id]} hasKey={store.settings.hasKey} cur={store.cur} partner={store.rec(store.cur).partner} onExtract={() => extract(f)} onApply={(y, w) => apply(f, y, w)} onRemove={() => remove(f)} />;
        })}
      </div>
    </div>
  );
}

function DocCard({ f, found, fl, busy, err, hasKey, cur, partner, onExtract, onApply, onRemove }: { f: FileEntry; found: [string, string, string][]; fl: Record<string, number | null>; busy?: string; err?: string; hasKey: boolean; cur: number; partner: boolean; onExtract: () => void; onApply: (y: number, who: "me" | "partner") => void; onRemove: () => void }) {
  const [year, setYear] = useState<number>(f.year && YEARS.includes(f.year) ? f.year : cur);
  const [who, setWho] = useState<"me" | "partner">("me");
  const personal = found.some(([, , d]) => d.startsWith("i."));
  const [confirm, setConfirm] = useState(false);
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center gap-2">
          <FileText className="text-muted-foreground size-4" /><span className="font-medium break-all">{f.name}</span>
          <span className="text-muted-foreground text-xs">{size(f.size)} · {new Date(f.added).toLocaleDateString("nl-NL")}</span>
          {f.year && <Badge variant="outline">Tax year {f.year}</Badge>}
          {f.applied && <Badge variant="secondary">Added to {f.applied}</Badge>}
        </div>
        {f.extracted?.document_type && <CardDescription>{f.extracted.document_type}</CardDescription>}
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        {busy && <div className="flex flex-col gap-1"><span className="text-sm">{busy}</span><AiCountdown expected={usualSeconds()} className="max-w-sm" /></div>}
        {err && <p className="text-negative text-sm">{err}</p>}
        {found.length > 0 && (
          <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
            {found.map(([k, l]) => <div key={k} className="flex justify-between gap-3 border-b border-dashed py-1"><dt>{l}</dt><dd className="privacy-sensitive tabular-nums font-medium">{eur(fl[k] as number)}</dd></div>)}
          </dl>
        )}
        {f.extracted?.notes && <p className="text-muted-foreground text-sm">{f.extracted.notes}</p>}
        {f.extracted && found.length === 0 && <p className="text-muted-foreground text-sm">No box 3 figures found in this document.</p>}
        <div className="flex flex-wrap items-center gap-2">
          {found.length > 0 && (<>
            <label htmlFor={`y-${f.id}`} className="text-sm">Add to tax year</label>
            <select id={`y-${f.id}`} value={year} onChange={(e) => setYear(Number(e.target.value))} className="border-input dark:bg-input/30 h-8 rounded-md border bg-transparent px-2 text-sm">{YEARS.map((y) => <option key={y}>{y}</option>)}</select>
            {partner && personal && <select aria-label="Whose document" value={who} onChange={(e) => setWho(e.target.value as "me" | "partner")} className="border-input dark:bg-input/30 h-8 rounded-md border bg-transparent px-2 text-sm"><option value="me">Mine</option><option value="partner">Partner's</option></select>}
            <Button size="sm" onClick={() => onApply(year, who)} disabled={f.applied === year}><Plus />{f.applied === year ? `Added to ${year}` : "Add figures"}</Button>
          </>)}
          {hasKey && !busy && <Button size="sm" variant="outline" onClick={onExtract}><Sparkles />{f.extracted ? "Read again" : "Read with Claude"}</Button>}
          <Button size="sm" variant="ghost" asChild><a href={fileUrl(f.id)} target="_blank" rel="noreferrer"><Eye />View</a></Button>
          {confirm
            ? <><span className="text-sm">Delete this file?</span><Button size="sm" variant="destructive" onClick={onRemove}>Delete</Button><Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button></>
            : <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}><Trash2 />Delete</Button>}
        </div>
      </CardContent>
    </Card>
  );
}
