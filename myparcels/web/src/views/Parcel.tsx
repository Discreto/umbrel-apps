/** One package: status, expected delivery, every tracking update in order, its details (read first; Edit shows
 *  the fields and Delete), check now, received. */
import { ArchiveRestore, Copy, ExternalLink, Loader2, PackageCheck, Pencil, RefreshCw, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, ErrorText, Field, Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CARRIERS, CarrierLogo, StatusChip, eta, statusLabel, when, type Parcel } from "@/components/parcel";
import { api, ApiError, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Detail extends Parcel { events: { at: number | null; text: string; place: string }[] }

export default function ParcelView({ id }: { id: string }) {
  const { go } = useNav();
  const [p, setP] = useState<Detail | null>(null);
  const [f, setF] = useState({ name: "", shop: "", postcode: "", carrier: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(false);
  const load = () => api<Detail>("GET", `/api/parcels/${id}`).then((d) => { setP(d); setF({ name: d.name, shop: d.shop, postcode: d.postcode, carrier: d.carrierCustom }); }, (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, [id]);
  useCrumbs(p ? (p.receivedAt ? [{ label: "Archive", onClick: () => go("archive") }, { label: p.name }] : [{ label: p.name }]) : [{ label: "Package" }], [p?.id, p?.name, p?.receivedAt]);

  if (error && !p) return <Notice tone="error">{error}</Notice>;
  if (!p) return <Loading />;
  const act = async (what: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(what);
    try { await fn(); notify(done); await load(); } catch (e) { notify(errorText(e), true); await load(); } finally { setBusy(""); }
  };
  const save = async () => {
    setBusy("save"); setError("");
    try { await api("PATCH", `/api/parcels/${p.id}`, f); notify("Saved"); setEditing(false); await load(); } catch (e) { setError(errorText(e)); } finally { setBusy(""); }
  };
  const changed = f.name !== p.name || f.shop !== p.shop || f.postcode !== p.postcode || f.carrier !== p.carrierCustom;
  const expected = eta(p.etaFrom, p.etaTo);

  return <>
    <PageHeader title={p.name} description={<span className="inline-flex flex-wrap items-center gap-2"><CarrierLogo carrier={p.carrier} logo={p.logo} className="size-7" />{[p.shop, p.carrier].filter(Boolean).join(" · ")}
      <button type="button" className="inline-flex items-center gap-1 font-mono text-xs hover:text-foreground" title="Copy tracking number"
        onClick={() => void navigator.clipboard?.writeText(p.number).then(() => notify("Tracking number copied"), () => {})}>{p.number}<Copy className="size-3" /></button></span>}
      action={p.receivedAt
        ? <Button variant="outline" disabled={busy !== ""} onClick={() => void act("restore", () => api("POST", `/api/parcels/${p.id}/restore`), "Back in your packages")}><ArchiveRestore />Back to my packages</Button>
        : <>
          {p.trackUrl && <Button variant="outline" asChild><a href={p.trackUrl} target="_blank" rel="noopener noreferrer"><ExternalLink />{p.carrier ? t("Track at {x}", { x: p.carrier }) : t("Track online")}</a></Button>}
          <Button variant="outline" disabled={busy !== ""} onClick={() => void act("check", async () => { const r = await api<{ warning: string }>("POST", `/api/parcels/${p.id}/check`); if (r.warning) throw new ApiError(200, "warning", r.warning); }, "Checked")}>
            {busy === "check" ? <Loader2 className="animate-spin" /> : <RefreshCw />}Check now</Button>
          <Button variant={p.status === "Delivered" ? "default" : "outline"} disabled={busy !== ""} onClick={() => void act("received", () => api("POST", `/api/parcels/${p.id}/received`), "Moved to the archive")}><PackageCheck />I received it</Button>
        </>} />
    <div className="flex flex-col gap-4">
      {p.error && <Notice tone="warn">{p.error.split(/(?<=[.!?])\s+/).map((x, i) => <span key={i}>{i ? " " : ""}{x}</span>)}</Notice>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Status" value={<StatusChip status={p.status} className="text-sm" />} hint={p.carrier ? `as reported by ${p.carrier}` : statusLabel(p.status)} />
        <Stat label={p.deliveredAt ? "Delivered" : "Expected"} value={p.deliveredAt ? when(p.deliveredAt) : expected || "Not known yet"} valueClass="text-xl @[250px]/card:text-xl" hint={p.receivedAt ? `Received ${fmtDate(p.receivedAt)}` : "as told by the carrier"} />
        <Stat label="Last checked" value={p.checkedAt ? when(p.checkedAt) : "Not yet"} valueClass="text-xl @[250px]/card:text-xl" hint={p.receivedAt ? "no longer tracked" : "checked automatically every few hours"} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[2fr_1fr]">
        <Section title="Tracking updates" description={p.events.length ? "Newest first." : undefined}>
          {p.events.length ? <ol className="flex flex-col">{p.events.map((e, i) => <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
            <span className={cn("relative z-10 mt-1 size-3 shrink-0 rounded-full border-2", i === 0 ? "border-primary bg-primary" : "border-muted-foreground/40 bg-card")} />
            {i < p.events.length - 1 && <span className="absolute top-4 bottom-0 left-[5px] w-0.5 bg-border" />}
            <div className="min-w-0 text-sm"><div className={i === 0 ? "font-medium" : ""}>{e.text || e.place}</div>
              <div className="text-xs text-muted-foreground">{[when(e.at), e.text ? e.place : ""].filter(Boolean).join(" · ")}</div></div>
          </li>)}</ol>
            : <p className="text-sm text-muted-foreground">No updates yet. The first ones usually appear when the carrier scans the package.</p>}
                  {p.trackNote && !p.receivedAt && <p className="mt-4 border-t pt-3 text-xs text-muted-foreground"><span translate="no">{t("Last answer from the tracking service: {x}", { x: p.trackNote })}</span></p>}
        </Section>
        <div className="flex flex-col gap-4">
          {/* read first; the fields (and Delete) only after Edit */}
          <Section title="Details" action={editing ? undefined : <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => setEditing(true)}><Pencil />Edit</Button>}>
            {editing ? <div className="flex flex-col gap-3">
              <Field label="What is it?"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} autoFocus /></Field>
              <Field label="Shop"><Input value={f.shop} onChange={(e) => setF({ ...f, shop: e.target.value })} maxLength={80} /></Field>
              <Field label="Carrier" hint="When the tracking service doesn't know it, or names it wrongly.">
                <Input value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} maxLength={60} list="carriers" placeholder={p.carrier || "e.g. GLS"} /></Field>
              <datalist id="carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
              <Field label="Your postcode" hint="Country code and postcode, like NL-1234AB or FR-75001. Some carriers, like PostNL, only share details with it."><Input value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} maxLength={20} placeholder="NL-1234AB" /></Field>
              <ErrorText msg={error} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={!changed || !f.name.trim() || busy !== ""} onClick={() => void save()}><Save />Save</Button>
                <Button variant="ghost" disabled={busy !== ""} onClick={() => { setEditing(false); setError(""); setF({ name: p.name, shop: p.shop, postcode: p.postcode, carrier: p.carrierCustom }); }}>Cancel</Button>
              </div>
              <div className="mt-2 flex flex-col gap-3 border-t pt-4">
                <p className="text-sm text-muted-foreground">Deletes this package and its updates from MyParcels.</p>
                <div><ConfirmButton size="default" confirmText="Delete this package?" onConfirm={async () => {
                  try { await api("DELETE", `/api/parcels/${p.id}`); notify("Package deleted"); go(p.receivedAt ? "archive" : "parcels"); } catch (e) { notify(errorText(e), true); }
                }}><Trash2 />Delete package</ConfirmButton></div>
              </div>
            </div>
            : <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
              {([["What is it?", p.name, false], ["Shop", p.shop, false], ["Carrier", p.carrierCustom || p.carrier, false], ["Tracking number", p.number, true], ["Your postcode", p.postcode, true]] as const).map(([k, v, mono]) =>
                <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt>
                  <dd className={cn("min-w-0 break-words", mono && "font-mono text-[13px]", !v && "text-muted-foreground")} translate={v ? "no" : undefined}>{v || "—"}</dd></div>)}
            </dl>}
          </Section>
        </div>
      </div>
    </div>
  </>;
}
