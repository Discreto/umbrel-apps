/** One voucher: what's left on it, until when, its code and PIN (shown on request), where to use it, the offers
 *  found for it, and marking it used. */
import { Barcode, Bell, BellOff, Check, Copy, Images, QrCode, ExternalLink, Eye, EyeOff, Loader2, Pencil, RefreshCw, RotateCcw, ShoppingBag, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ExpiryPill, OrgBadge } from "@/components/voucher-bits";
import { VoucherForm } from "@/components/voucher-form";
import { VoucherFiles } from "@/components/voucher-files";
import { BarcodeDialog } from "@/components/barcode";
import { ConfirmButton, ErrorText, Field, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { fmtDate } from "@/lib/format";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { getVoucher, money, moneyInput, parseMoney, valueOf, vouchersChanged, type Voucher } from "@/lib/vouchers";
import { cn } from "@/lib/utils";

/** The code or PIN: dots until asked, then the value with Copy. Copy also works without showing it. */
function Secret({ label, hint, value, onReveal }: { label: string; hint: string; value: string | null; onReveal: () => Promise<string | null> }) {
  const [shown, setShown] = useState(false);
  const copy = async () => {
    const v = value ?? await onReveal();
    if (v === null) return;
    try { await navigator.clipboard.writeText(v); notify(t("Copied")); } catch { notify(t("Copying isn't allowed here. Show it and copy it by hand."), true); }
  };
  return <div className="flex flex-col gap-1.5">
    <div className="text-xs font-medium text-muted-foreground uppercase">{label}</div>
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-48 flex-1 rounded-md border bg-muted/40 px-3 py-2 font-mono text-base break-all select-all" translate="no">
        {shown && value !== null ? value : `••••••••${hint ? ` ${hint}` : ""}`}</code>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" onClick={async () => { if (shown) return setShown(false); if ((value ?? await onReveal()) !== null) setShown(true); }}>
          {shown ? <EyeOff /> : <Eye />}{shown ? t("Hide") : t("Show")}</Button>
        <Button variant="outline" size="sm" onClick={() => void copy()}><Copy />{t("Copy")}</Button>
      </div>
    </div>
  </div>;
}

export default function VoucherView({ id }: { id: string }) {
  const { go } = useNav();
  const [v, setV] = useState<Voucher | null>(null);
  const [missing, setMissing] = useState(false);
  const [secret, setSecret] = useState<{ code: string; pin: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [barcode, setBarcode] = useState<{ code: string; kind: "qr" | "bar" } | null>(null);
  const [balance, setBalance] = useState("");
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  useCrumbs(v ? [{ label: <span translate="no">{v.organisation}</span> }] : undefined, [v?.organisation]);
  const show = (x: Voucher) => { setV(x); setBalance(moneyInput(x.balance)); };
  useEffect(() => { getVoucher(id).then(show, () => setMissing(true)); }, [id]);

  if (missing) return <Notice tone="warn" title={t("This voucher isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("vouchers")}>{t("Back to vouchers")}</Button>}>{t("It may have been deleted.")}</Notice>;
  if (!v) return <Loading />;

  const reveal = async () => {
    if (secret) return secret;
    try { const r = await api<{ code: string; pin: string }>("POST", `/api/vouchers/${encodeURIComponent(v.id)}/reveal`); setSecret(r); return r; }
    catch (e) { notify(errorText(e), true); return null; }
  };
  const patch = async (what: string, body: Record<string, unknown>, done?: string) => {
    setBusy(what); setError("");
    try { const r = await api<{ voucher: Voucher }>("PATCH", `/api/vouchers/${encodeURIComponent(v.id)}`, body); show(r.voucher); vouchersChanged(); if (done) notify(t(done)); }
    catch (e) { setError(errorText(e)); } finally { setBusy(""); }
  };
  const checkOffers = async () => {
    setBusy("offers");
    try {
      const r = await api<{ found: number; error: string; voucher: Voucher }>("POST", `/api/vouchers/${encodeURIComponent(v.id)}/offers/check`);
      show(r.voucher);
      if (r.error) notify(t(r.error), true); else notify(r.found ? plural(r.found, "{n} new offer found", "{n} new offers found") : t("Nothing new since the last look"));
    } catch (e) { notify(errorText(e), true); } finally { setBusy(""); }
  };
  const value = valueOf(v);
  const fits = (price: number | null) => price !== null && value !== null && price <= value;
  const offers = v.offers;

  return <>
    <PageHeader title={<span className="flex items-center gap-3"><OrgBadge name={v.organisation} website={v.website} size="lg" /><span className="min-w-0"><span className="block truncate" translate="no">{v.organisation}</span>
      {v.title && <span className="block truncate text-sm font-normal text-muted-foreground lg:text-base">{v.title}</span>}</span></span>}
      action={<>
        {v.website && <Button asChild variant="outline"><a href={v.website} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Open website")}</a></Button>}
        <Button variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Edit")}</Button>
      </>} />
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <Section title={t("Voucher")} action={<ExpiryPill v={v} />} contentClassName="flex flex-col gap-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div><div className="text-sm text-muted-foreground">{v.amount !== null && v.balance !== v.amount ? t("Left on it") : t("Worth")}</div>
              <div className="privacy-sensitive text-3xl font-medium tabular-nums">{value !== null ? money(value, v.currency) : "—"}</div></div>
            {v.amount !== null && v.balance !== v.amount && <div><div className="text-sm text-muted-foreground">{t("Amount")}</div><div className="privacy-sensitive text-lg tabular-nums">{money(v.amount, v.currency)}</div></div>}
            <div><div className="text-sm text-muted-foreground">{t("Expires")}</div><div className="text-lg">{v.expiresOn ? dateText(v.expiresOn) : t("Never")}</div></div>
          </div>
          {v.hasCode && <Secret label={t("Voucher code")} hint={v.codeHint} value={secret?.code ?? null} onReveal={async () => (await reveal())?.code ?? null} />}
          {v.hasCode && <div className="flex flex-wrap gap-2">
            {(["qr", "bar"] as const).map((kind) => <Button key={kind} variant="outline" onClick={async () => { const s = await reveal(); if (s?.code) setBarcode({ code: s.code, kind }); }}>
              {kind === "qr" ? <QrCode /> : <Barcode />}{t(kind === "qr" ? "Show as QR code" : "Show as barcode")}</Button>)}</div>}
          {v.hasPin && <Secret label={t("PIN")} hint="" value={secret?.pin ?? null} onReveal={async () => (await reveal())?.pin ?? null} />}
          {!v.hasCode && !v.hasPin && <p className="text-sm text-muted-foreground">{t("No code saved. Add it with Edit.")}</p>}
          {v.note && <p className="text-sm whitespace-pre-line">{v.note}</p>}
        </Section>

        <Section title={<><Images className="size-4" />{t("Photos and files")}</>}>
          <VoucherFiles voucherId={v.id} files={v.files ?? []} onChange={(files) => setV({ ...v, files })} />
        </Section>

        <Section title={<><ShoppingBag className="size-4" />{t("Offers to use it on")}</>}
          action={v.offersUrl ? <Button size="sm" variant="outline" disabled={busy === "offers"} onClick={() => void checkOffers()}>{busy === "offers" ? <Loader2 className="animate-spin" /> : <RefreshCw />}{t("Check now")}</Button> : undefined}
          description={v.offersUrl ? <>{t("Watching")} <a href={v.offersUrl} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">{v.offersUrl.replace(/^https?:\/\//, "")}</a>
            {v.offersKeywords && <> · {t("only offers mentioning {x}", { x: v.offersKeywords })}</>}</> : undefined}
          contentClassName="flex flex-col gap-3">
          {!v.offersUrl ? <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">{t("Add the organisation's offers page or news feed, and MyVouchers looks at it once a day from your Umbrel. You get a notification when something new appears, with its price and whether it fits this voucher.")}</p>
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Add an offers page")}</Button></div>
          : <>
            {v.offersError && <Notice tone="warn">{t(v.offersError)}</Notice>}
            {offers?.items.length ? <div className="flex flex-col divide-y rounded-lg border">{offers.items.map((o) => <a key={o.url} href={o.url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-accent/40">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{o.title}</span><span className="block text-xs text-muted-foreground">{t("Found {date}", { date: fmtDate(o.foundAt) })}</span></span>
              {o.price !== null && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums", fits(o.price) ? "bg-positive/10 text-positive" : "bg-muted text-muted-foreground")}>
                {money(o.price, v.currency)}{fits(o.price) ? ` · ${t("fits")}` : ""}</span>}
              <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" /></a>)}</div>
              : <p className="text-sm text-muted-foreground">{v.offersCheckedAt ? t("Nothing new yet. New offers appear here when the page changes.") : t("Not looked at yet: the first look happens within the hour, or press Check now.")}</p>}
            {v.offersCheckedAt && <p className="text-xs text-muted-foreground">{t("Last looked {date}", { date: fmtDate(v.offersCheckedAt) })}{offers?.watching ? ` · ${plural(offers.watching, "{n} item on the page", "{n} items on the page")}` : ""}</p>}
          </>}
        </Section>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Section title={t("Using it")} contentClassName="flex flex-col gap-4">
          {v.status === "active" ? <>
            {v.amount !== null && <form className="flex items-end gap-2" onSubmit={(e) => {
              e.preventDefault();
              const c = parseMoney(balance);
              if (c === null || Number.isNaN(c)) return setError(t("Enter amounts like 25 or 12,50."));
              void patch("balance", { balance: c }, "Balance saved");
            }}>
              <Field label={t("Balance left")} className="min-w-0 flex-1"><Input className="tabular-nums" inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} maxLength={12} /></Field>
              <Button type="submit" variant="secondary" disabled={!!busy}>{busy === "balance" && <Loader2 className="animate-spin" />}{t("Save")}</Button>
            </form>}
            <Button variant="outline" disabled={!!busy} onClick={() => void patch("used", { status: "used", ...(v.amount !== null ? { balance: 0 } : {}) }, "Marked as used")}><Check />{t("Mark as used")}</Button>
          </> : <>
            <p className="text-sm text-muted-foreground">{t("Marked as used on {date}.", { date: fmtDate(v.usedAt) })}</p>
            <Button variant="outline" disabled={!!busy} onClick={() => void patch("used", { status: "active" }, "Back in use")}><RotateCcw />{t("Put back in use")}</Button>
          </>}
          <ErrorText msg={error} />
        </Section>

        <Section title={<>{v.remind ? <Bell className="size-4" /> : <BellOff className="size-4" />}{t("Reminders")}</>} contentClassName="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{!v.expiresOn ? t("This voucher has no expiry date, so there's nothing to remind you of.")
            : v.remind ? t("You get a notification before it expires, on the days chosen in Settings → Notifications.") : t("No reminders for this voucher.")}</p>
          {v.expiresOn && <div><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void patch("remind", { remind: !v.remind })}>
            {v.remind ? <BellOff /> : <Bell />}{v.remind ? t("Turn reminders off") : t("Turn reminders on")}</Button></div>}
        </Section>

        <div className="flex justify-end">
          <ConfirmButton confirmText="Click again to delete" onConfirm={async () => {
            try { await api("DELETE", `/api/vouchers/${encodeURIComponent(v.id)}`); vouchersChanged(); notify(t("Voucher deleted")); go("vouchers"); } catch (e) { notify(errorText(e), true); }
          }}><Trash2 />{t("Delete voucher")}</ConfirmButton>
        </div>
      </div>
    </div>
    {barcode && <BarcodeDialog code={barcode.code} kind={barcode.kind} scanned={v.codeFormat} title={v.organisation} onClose={() => setBarcode(null)} />}
    {editing && <VoucherForm voucher={v} onClose={() => setEditing(false)} onSaved={(x) => { setEditing(false); setSecret(null); show(x); }} />}
  </>;
}
