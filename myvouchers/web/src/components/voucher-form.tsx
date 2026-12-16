/** Add or edit a voucher: who it's from, what it's worth, until when, its code and PIN, where to use it, and
 *  (optionally) a page or feed of that organisation's offers to watch. */
import { ImagePlus, Loader2, Pencil, Plus, ScanLine, Search, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ConfirmButton, ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { OrgPicker } from "@/components/org-picker";
import { FILE_ACCEPT, FileTile } from "@/components/voucher-files";
import { discoverOffers, fileUrl, getVoucher, isImage, listOrganisations, uploadFile, moneyInput, parseMoney, vouchersChanged, type Organisation, type Voucher } from "@/lib/vouchers";

// the scanner (and its WebAssembly) loads only when it is opened
const Scanner = lazy(() => import("@/components/scanner").then((m) => ({ default: m.Scanner })));

const CURRENCIES = ["EUR", "GBP", "USD", "CHF", "DKK", "SEK", "NOK", "PLN", "CZK", "BRL"];

export function VoucherForm({ voucher, onClose, onSaved, onDeleted }: { voucher?: Voucher; onClose: () => void; onSaved: (v: Voucher) => void; onDeleted?: () => void }) {
  const [f, setF] = useState({
    organisation: voucher?.organisation ?? "", title: voucher?.title ?? "", website: voucher?.website ?? "", currency: voucher?.currency ?? "EUR",
    amount: moneyInput(voucher?.amount ?? null), balance: voucher && voucher.balance !== voucher.amount ? moneyInput(voucher.balance) : "",
    expiresOn: voucher?.expiresOn ?? "", code: "", pin: "", note: voucher?.note ?? "", remind: voucher?.remind ?? true,
    offersUrl: voucher?.offersUrl ?? "", offersKeywords: voucher?.offersKeywords ?? "",
  });
  const [loaded, setLoaded] = useState(!voucher || (!voucher.hasCode && !voucher.hasPin));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // editing: the code and PIN are fetched (only now) so they can be corrected
  useEffect(() => {
    if (loaded || !voucher) return;
    api<{ code: string; pin: string }>("POST", `/api/vouchers/${encodeURIComponent(voucher.id)}/reveal`)
      .then((r) => { setF((x) => ({ ...x, code: r.code, pin: r.pin })); setLoaded(true); }, (e) => setError(errorText(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [orgs, setOrgs] = useState<Organisation[]>([]);
  useEffect(() => { listOrganisations().then(setOrgs, () => setOrgs([])); }, []);
  const [scanning, setScanning] = useState(false);
  // the barcode type of a scanned code (to draw it again at a till); typing the code by hand drops it
  const [codeFormat, setCodeFormat] = useState(voucher?.codeFormat ?? "");
  // photos and PDFs to add once the voucher is saved
  const [pending, setPending] = useState<{ file: File; url: string }[]>([]);
  // the ones already saved that you remove here: deleted when you save, kept when you cancel
  const [dropped, setDropped] = useState<Set<string>>(new Set());
  const kept = (voucher?.files ?? []).filter((x) => !dropped.has(x.id));
  const room = Math.max(0, 10 - kept.length);
  const fileInput = useRef<HTMLInputElement>(null);
  const addPending = (list: File[]) => setPending((p) => [...p, ...list.map((file) => ({ file, url: file.type.startsWith("image/") ? URL.createObjectURL(file) : "" }))].slice(0, room));
  useEffect(() => () => pending.forEach((p) => p.url && URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  // the offers feed or page: filled in from what MyVouchers knows, or looked for on the website (from the Umbrel)
  const [finding, setFinding] = useState(false), [found, setFound] = useState<"feed" | "page" | "known" | "none" | null>(null);
  const lookedAt = useRef(voucher?.website ?? "");
  const find = async (website: string, quiet: boolean) => {
    const w = website.trim();
    if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(w)) { if (!quiet) setFound("none"); return; }
    lookedAt.current = w; setFinding(true);
    try {
      const r = await discoverOffers(w);
      setF((x) => (!r.offersUrl || (quiet && x.offersUrl) ? x : { ...x, offersUrl: r.offersUrl }));
      setFound(r.kind ?? "none");
    } catch { setFound("none"); } finally { setFinding(false); }
  };
  const pickOrg = (name: string, known: Organisation | null) => {
    const website = f.website || known?.website || "", offersUrl = f.offersUrl || known?.offersUrl || "";
    setF((x) => ({ ...x, organisation: name, website, offersUrl }));
    if (known?.offersUrl && !f.offersUrl) setFound("known");
    else if (!offersUrl && website && website !== lookedAt.current) void find(website, true);
  };
  const websiteDone = () => { if (!f.offersUrl && f.website.trim() && f.website.trim() !== lookedAt.current) void find(f.website, true); };
  const save = async () => {
    setError("");
    const amount = parseMoney(f.amount), balance = parseMoney(f.balance);
    if (Number.isNaN(amount) || Number.isNaN(balance)) return setError(t("Enter amounts like 25 or 12,50."));
    const body = {
      organisation: f.organisation.trim(), title: f.title.trim(), website: f.website.trim(), currency: f.currency,
      amount, balance: balance ?? amount, expiresOn: f.expiresOn || null, note: f.note.trim(), remind: f.remind,
      offersUrl: f.offersUrl.trim(), offersKeywords: f.offersKeywords.trim(), code: f.code.trim(), pin: f.pin.trim(), codeFormat: f.code.trim() ? codeFormat : "",
    };
    setBusy(true);
    try {
      const r = voucher ? await api<{ voucher: Voucher }>("PUT", `/api/vouchers/${encodeURIComponent(voucher.id)}`, body)
        : await api<{ voucher: Voucher }>("POST", "/api/vouchers", body);
      let saved = r.voucher, failed = 0;
      for (const id of dropped) { try { await api("DELETE", fileUrl(saved.id, id)); } catch (e) { failed++; notify(errorText(e), true); } }
      for (const p of pending) { try { await uploadFile(saved.id, p.file); } catch (e) { failed++; notify(`${p.file.name}: ${errorText(e)}`, true); } }
      if (pending.length || dropped.size) saved = await getVoucher(saved.id).catch(() => saved);
      if (!failed) notify(t(voucher ? "Saved" : "Voucher added"));
      vouchersChanged(); onSaved(saved);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel wide title={voucher ? <><Pencil className="size-4" />{t("Edit voucher")}</> : <><Plus className="size-4" />{t("Add a voucher")}</>} onClose={onClose}
    description={t("The code and PIN are stored encrypted on your Umbrel and only shown when you ask for them.")}
    footer={<>
      {voucher && onDeleted && <><ConfirmButton size="default" confirmText="Click again to delete" onConfirm={async () => {
        try { await api("DELETE", `/api/vouchers/${encodeURIComponent(voucher.id)}`); vouchersChanged(); notify(t("Voucher deleted")); onDeleted(); } catch (e) { setError(errorText(e)); }
      }}><Trash2 />{t("Delete voucher")}</ConfirmButton><span className="flex-1" /></>}
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
      <Button disabled={busy || !loaded || !f.organisation.trim()} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t(voucher ? "Save" : "Add voucher")}</Button>
    </>}>
    <FormGrid>
      <Field label={t("Organisation")} hint={t("Pick one or type a new name.")}>
        <OrgPicker value={f.organisation} website={f.website} options={orgs} onPick={pickOrg} autoOpen={!voucher} /></Field>
      <Field label={t("Description (optional)")}><Input value={f.title} onChange={set("title")} maxLength={120} placeholder={t("e.g. Gift card, Travel voucher")} /></Field>
      <Field label={t("Amount")} hint={t("Leave empty for a voucher without an amount (e.g. a night away).")}>
        <div className="flex gap-2"><Input className="min-w-0 flex-1 tabular-nums" inputMode="decimal" value={f.amount} onChange={set("amount")} maxLength={12} placeholder="25,00" />
          <div className="w-24 shrink-0"><NativeSelect value={f.currency} onChange={set("currency")} aria-label={t("Currency")}>
            {[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></div></div></Field>
      <Field label={t("Balance left (optional)")} hint={t("When part of it has been used.")}><Input className="tabular-nums" inputMode="decimal" value={f.balance} onChange={set("balance")} maxLength={12} placeholder={f.amount || "—"} /></Field>
      <Field label={t("Voucher code")}>
        <div className="flex gap-2"><Input className="min-w-0 flex-1 font-mono" value={f.code} onChange={(e) => { set("code")(e); setCodeFormat(""); }} maxLength={200} autoComplete="off" spellCheck={false} translate="no" disabled={!loaded} />
          <Button variant="outline" size="icon" className="shrink-0" onClick={() => setScanning((s) => !s)} disabled={!loaded} aria-expanded={scanning} aria-label={t("Scan the code")} title={t("Scan the code")}><ScanLine /></Button></div></Field>
      {scanning && <div className="sm:col-span-2 lg:col-span-3"><Suspense fallback={<div className="flex h-24 items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>}>
        <Scanner onClose={() => setScanning(false)} onResult={(code, format, photo) => {
          setF((x) => ({ ...x, code: code.trim().slice(0, 200) })); setCodeFormat(format); setScanning(false);
          if (photo) addPending([photo]);
          notify(t(photo ? "Code scanned; the photo is added to the voucher" : "Code scanned"));
        }} /></Suspense></div>}
      <Field label={t("PIN (if it has one)")}><Input value={f.pin} onChange={set("pin")} maxLength={50} autoComplete="off" spellCheck={false} className="font-mono" translate="no" disabled={!loaded} /></Field>
      <Field label={t("Expiry date")} hint={t("Leave empty when it doesn't expire.")}><Input type="date" value={f.expiresOn} onChange={set("expiresOn")} max="2100-12-31" /></Field>
      <Field label={t("Website")} hint={t("Where you use the voucher, check its balance or get it again.")}>
        <Input type="url" value={f.website} onChange={set("website")} onBlur={websiteDone} maxLength={500} placeholder="https://" spellCheck={false} /></Field>
    </FormGrid>
    <Field label={t("Note (optional)")}><Textarea value={f.note} onChange={set("note")} maxLength={2000} rows={2} placeholder={t("e.g. a present from Ana; only in Dutch shops")} /></Field>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.remind} onCheckedChange={(v) => setF({ ...f, remind: v === true })} />{t("Remind me before it expires")}</label>
    <div className="flex flex-col gap-3 border-t pt-4">
      <div><div className="text-sm font-medium">{t("Offers to use it on (optional)")}</div>
        <p className="text-sm text-muted-foreground">{t("The organisation's news feed (RSS) or offers page. MyVouchers fills it in when it knows it or finds it on the website, looks at it once a day from your Umbrel and tells you what's new. Nothing about you or the voucher is sent.")}</p></div>
      <FormGrid className="lg:grid-cols-2">
        <Field label={t("Offers page or feed")} hint={finding ? <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" />{t("Looking on the website…")}</span>
          : found === "feed" ? t("Found the news feed on the website.") : found === "page" ? t("Found an offers page on the website; check it's the right one.")
          : found === "known" ? t("Filled in from what MyVouchers knows about this organisation.") : found === "none" ? t("Nothing found on the website. Paste the address if you know it.") : undefined}>
          <div className="flex gap-2"><Input className="min-w-0 flex-1" type="url" value={f.offersUrl} onChange={(e) => { set("offersUrl")(e); setFound(null); }} maxLength={500} placeholder="https://" spellCheck={false} />
            <Button variant="outline" className="shrink-0" disabled={finding || !f.website.trim()} onClick={() => void find(f.website, false)} title={t("Look for it on the website")}><Search />{t("Find")}</Button></div></Field>
        <Field label={t("Only offers mentioning")} hint={t("Words separated by commas; empty for everything new.")}><Input value={f.offersKeywords} onChange={set("offersKeywords")} maxLength={300} placeholder={t("e.g. sofa, concert, Lisbon")} /></Field>
      </FormGrid>
    </div>
    <div className="flex flex-col gap-3 border-t pt-4">
      <div><div className="text-sm font-medium">{t("Photos and files (optional)")}</div>
        <p className="text-sm text-muted-foreground">{voucher ? t("Photos and PDFs you add or remove here change when you save.")
          : t("A photo of the card, its QR code or the e-mail with the voucher (PDF). Stored encrypted on your Umbrel.")}</p></div>
      {(kept.length > 0 || pending.length > 0) && <div className="flex flex-wrap gap-2">{voucher && kept.map((x) => <FileTile key={x.id} src={isImage(x) ? fileUrl(voucher.id, x.id) : undefined} pdf={!isImage(x)} name={x.name}
        onRemove={() => setDropped((d) => new Set(d).add(x.id))} />)}{pending.map((p, i) => <FileTile key={p.url || `${p.file.name}-${i}`} src={p.url} pdf={!p.url} name={p.file.name}
        onRemove={() => setPending((x) => { if (x[i]?.url) URL.revokeObjectURL(x[i]!.url); return x.filter((_, j) => j !== i); })} />)}</div>}
      <div>
        <input ref={fileInput} type="file" multiple accept={FILE_ACCEPT} className="hidden" onChange={(e) => { addPending([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <Button size="sm" variant="outline" disabled={pending.length >= room} onClick={() => fileInput.current?.click()}><ImagePlus />{t("Add photo or PDF")}</Button>
      </div>
    </div>
    <ErrorText msg={error} />
  </FormPanel>;
}
