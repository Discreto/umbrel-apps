/** Your packages: grouped by what needs your attention, each as a card; add a package; check all now. */
import { CheckCheck, KeyRound, Loader2, Package, PackageCheck, Plus, RefreshCw } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAddRequest } from "@/components/kit/app-shell";
import { EmptyState, ErrorText, Field, FormGrid, FormPanel, Loading, Notice, Section, Stat } from "@/components/kit/blocks";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CARRIERS, CarrierLogo, StatusChip, eta, statusLabel, when, type Parcel } from "@/components/parcel";
import { api, errorText } from "@/lib/api";
import { t, plural } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

const GROUPS: { key: Parcel["group"]; title: string; description: string }[] = [
  { key: "delivered", title: "Delivered", description: "Confirm you received it and it moves to the archive." },
  { key: "today", title: "Arriving today", description: "Out for delivery, expected today, or ready to pick up." },
  { key: "problem", title: "Needs attention", description: "A failed delivery or a problem the carrier reported." },
  { key: "transit", title: "On the way", description: "Moving through the carrier's network." },
  { key: "waiting", title: "Waiting for the first scan", description: "Registered by the shop, or no tracking yet." },
];

export function AddParcel({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState({ number: "", name: "", shop: "", postcode: "", carrier: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e?: FormEvent) => {
    e?.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api<{ parcel: Parcel; warning: string }>("POST", "/api/parcels", f);
      notify(r.warning ? `Package added. ${r.warning}` : "Package added", !!r.warning);
      onAdded(); onClose();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return <FormPanel title="Add a package" description="Paste the tracking number from the shop's e-mail. PostNL and DHL numbers are recognised; others work too. For PostNL, add your postcode to see every detail." onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => void save()} disabled={busy || !f.number.trim() || !f.name.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Plus />}Add package</Button></>}>
    <form onSubmit={save} className="flex flex-col gap-4">
      <FormGrid>
        <Field label="Tracking number"><Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} placeholder="e.g. 3SABCD1234567" maxLength={80} autoFocus autoComplete="off" /></Field>
        <Field label="What is it?"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. New headphones" maxLength={80} /></Field>
        <Field label="Shop (optional)"><Input value={f.shop} onChange={(e) => setF({ ...f, shop: e.target.value })} placeholder="e.g. Coolblue" maxLength={80} /></Field>
        <Field label="Your postcode (optional)" hint="With the country code, like NL-1234AB or FR-75001."><Input value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} placeholder="NL-1234AB" maxLength={20} /></Field>
        <Field label="Carrier (optional)" hint="Only when it isn't recognised."><Input value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} list="carriers-add" placeholder="e.g. GLS" maxLength={60} /></Field>
      </FormGrid>
      <datalist id="carriers-add">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
      <ErrorText msg={error} />
      <button type="submit" className="hidden" />
    </form>
  </FormPanel>;
}

function ParcelCard({ p, onReceived }: { p: Parcel; onReceived: (p: Parcel) => void }) {
  const { go } = useNav();
  const [busy, setBusy] = useState(false);
  const expected = eta(p.etaFrom, p.etaTo);
  return <div className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-card shadow-border-xs transition-shadow hover:shadow-md">
    <button type="button" className="flex flex-1 flex-col gap-2 px-4 pt-4 pb-3 text-left hover:bg-secondary/30" onClick={() => go(`parcel/${p.id}`)}>
      <div className="flex items-start gap-3">
        <CarrierLogo carrier={p.carrier} logo={p.logo} />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{[p.shop, p.carrier].filter(Boolean).join(" · ") || "Carrier not known yet"}</span></span>
        <StatusChip status={p.status} />
      </div>
      {p.latest ? <div className="text-sm"><span className="line-clamp-2">{p.latest.text || p.latest.place}</span>
        <span className="text-xs text-muted-foreground">{[when(p.latest.at), p.latest.text ? p.latest.place : ""].filter(Boolean).join(" · ")}</span></div>
        : <div className="text-sm text-muted-foreground">{p.error || "No tracking updates yet."}</div>}
      {p.error && p.latest && <div className="text-xs text-negative">{p.error}</div>}
    </button>
    <div className="flex items-center gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1 truncate font-mono">{p.number}</span>
      {p.group === "delivered" ? <Button size="sm" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await api("POST", `/api/parcels/${p.id}/received`); onReceived(p); } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
      }}><PackageCheck />I received it</Button>
        : expected ? <span className="shrink-0">Expected <span className="font-medium text-foreground">{expected}</span></span> : null}
    </div>
  </div>;
}

/** The package to look out for: arriving today, else the one expected first, else the one that moved last. */
function nextUp(list: Parcel[]): Parcel | undefined {
  const due = (p: Parcel) => p.etaTo ?? p.etaFrom ?? Infinity, moved = (p: Parcel) => p.latest?.at ?? 0;
  const first = (g: Parcel["group"]) => list.filter((p) => p.group === g).sort((a, b) => due(a) - due(b) || moved(b) - moved(a))[0];
  return first("today") ?? first("transit") ?? first("problem") ?? first("waiting") ?? first("delivered");
}

function NextParcel({ p }: { p: Parcel }) {
  const { go } = useNav();
  return <Hero cover={<Cover hue={20} icon={Package} />} label={p.group === "today" ? t("Arriving today") : p.group === "delivered" ? t("Delivered") : t("Up next")}
    kicker={<><CarrierLogo carrier={p.carrier} logo={p.logo} className="size-7 border-0" /><span className="truncate" translate="no">{[p.carrier, p.shop].filter(Boolean).join(" · ") || p.number}</span></>}
    title={p.name} translateTitle={false} onOpen={() => go(`parcel/${p.id}`)}
    note={p.latest && <span className="line-clamp-1">{p.latest.text || p.latest.place}</span>}>
    <HeroCell label={p.deliveredAt ? t("Delivered") : t("Expected")} value={p.deliveredAt ? when(p.deliveredAt) : eta(p.etaFrom, p.etaTo) || t("Not known yet")} />
    <HeroCell label={t("Status")} value={t(statusLabel(p.status))} />
    <HeroCell label={t("Last update")} value={when(p.latest?.at ?? null) || "–"} className="hidden sm:flex" />
  </Hero>;
}

export default function Parcels() {
  const { go } = useNav();
  const [list, setList] = useState<Parcel[] | null>(null);
  const [archived, setArchived] = useState(0);
  const [keySet, setKeySet] = useState(true);
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const load = () => api<{ parcels: Parcel[]; counts: { archived: number } }>("GET", "/api/parcels").then((r) => { setList(r.parcels); setArchived(r.counts.archived); }, (e) => setError(errorText(e)));
  useEffect(() => { void load(); api<{ trackKeySet: boolean }>("GET", "/api/settings").then((s) => setKeySet(s.trackKeySet), () => {}); }, []);

  useAddRequest(() => setAdding(true));
  const next = nextUp(list ?? []);

  const checkAll = async () => {
    setChecking(true);
    try { const r = await api<{ updated: number; errors: string[] }>("POST", "/api/parcels-check-all"); notify(r.errors[0] ? r.errors[0] : `Checked: ${r.updated} package${r.updated === 1 ? "" : "s"} updated`, !!r.errors[0]); await load(); }
    catch (e) { notify(errorText(e), true); } finally { setChecking(false); }
  };
  const count = (g: Parcel["group"]) => list?.filter((p) => p.group === g).length ?? 0;

  return <>
    {adding && <AddParcel onClose={() => setAdding(false)} onAdded={() => void load()} />}
    <div className="flex flex-col gap-6">
      {!keySet && <Notice tone="warn" title="Connect a tracking service first" action={<Button size="sm" variant="outline" onClick={() => go("settings")}><KeyRound />Add API key</Button>}>
        MyParcels gets tracking updates from pkge.net (or 17TRACK). Make a free account, copy its API key and add it in Settings → Tracking service. You can add packages already.</Notice>}
      <ErrorText msg={error} />
      {next && <NextParcel p={next} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Stat dark className="col-span-2 sm:col-span-1" label="On the way" value={(list?.length ?? 0) - count("delivered")} hint={count("problem") ? plural(count("problem"), "{n} needs attention", "{n} need attention") : "everything looks fine"} />
        <Stat label="Arriving today" value={count("today")} hint="out for delivery or expected today" />
        <Stat label="Delivered" value={count("delivered")} hint={`to confirm · ${archived} in the archive`} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight whitespace-nowrap sm:text-xl">{t("Your packages")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void checkAll()} disabled={checking || !list?.length || !keySet}>{checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}Check all now</Button>
          <Button onClick={() => setAdding(true)}><Plus />Add a package</Button>
        </div>
      </div>
      {list === null ? <Loading />
        : !list.length ? <Section title="No packages yet"><EmptyState icon={Package} title="Follow your first package" action={<Button onClick={() => setAdding(true)}><Plus />Add a package</Button>}>
          Add the tracking number from the shop's e-mail and MyParcels keeps an eye on it for you.</EmptyState></Section>
        : GROUPS.filter((g) => count(g.key)).map((g) => <section key={g.key} className="flex flex-col gap-3">
          <div><h3 className="flex items-center gap-2 font-medium">{g.key === "delivered" ? <CheckCheck className="size-4 text-positive" /> : null}{t(g.title)} <span className="font-normal text-muted-foreground tabular-nums">{count(g.key)}</span></h3>
            <p className="text-sm text-muted-foreground">{g.description}</p></div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.filter((p) => p.group === g.key).map((p) => <ParcelCard key={p.id} p={p} onReceived={(x) => { notify(`"${x.name}" moved to the archive`); void load(); }} />)}</div>
        </section>)}
    </div>
  </>;
}
