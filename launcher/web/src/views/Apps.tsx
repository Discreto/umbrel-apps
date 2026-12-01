/** Your apps as tiles: each opens its own address in a new tab. Add the umbrel-apps store apps with one click,
 *  or any other address; rename, reorder and remove in edit mode. */
import { ArrowDown, ArrowUp, Check, ExternalLink, LayoutGrid, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorText, Field, FormGrid, FormPanel, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Link { id: string; name: string; url: string; note: string; icon: string; position: number }
/** The store's own apps, at "<name>.<this launcher's parent domain>". */
const STORE = [
  { icon: "myfinances", name: "MyFinances", sub: "myfinances", note: "Bank uploads, spending, mortgage and taxes" },
  { icon: "streamscout", name: "StreamScout", sub: "streamscout", note: "Where series and movies stream" },
  { icon: "cvmatcher", name: "CV Matcher", sub: "cvmatcher", note: "Your CVs against jobs" },
  { icon: "myparcels", name: "MyParcels", sub: "myparcels", note: "Your packages on their way" },
  { icon: "mycollections", name: "MyCollections", sub: "mycollections", note: "Pins, lanyards and other collections" },
  { icon: "mypictures", name: "MyPictures", sub: "mypictures", note: "Your photos by month and tag" },
  { icon: "myflights", name: "MyFlights", sub: "myflights", note: "Your flights, delays and gates" },
];
const parentDomain = () => { const parts = location.hostname.split("."); return parts.length >= 3 && !/^\d+$/.test(parts.at(-1)!) ? parts.slice(1).join(".") : ""; };
const safe = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : undefined; } catch { return undefined; } };
const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
const COLORS = ["bg-blue-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-violet-500", "bg-cyan-500", "bg-orange-500"];

function TileIcon({ l }: { l: Pick<Link, "icon" | "name"> }) {
  if (l.icon) return <img src={`/icons/${l.icon}.svg`} alt="" className="size-14 rounded-2xl" />;
  const c = COLORS[[...l.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  return <span className={cn("flex size-14 items-center justify-center rounded-2xl text-xl font-semibold text-white", c)}>{l.name.trim().slice(0, 1).toUpperCase()}</span>;
}

function LinkForm({ link, onClose, onSaved }: { link: Link | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: link?.name ?? "", url: link?.url ?? "", note: link?.note ?? "" });
  const [error, setError] = useState("");
  const save = async (e?: FormEvent) => {
    e?.preventDefault(); setError("");
    try {
      if (link) await api("PATCH", `/api/links/${link.id}`, f); else await api("POST", "/api/links", f);
      onSaved(); onClose();
    } catch (err) { setError(errorText(err)); }
  };
  return <FormPanel title={link ? "Edit tile" : "Add a tile"} description="Any web address: one of your apps through the tunnel, or something else you open often." onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => void save()} disabled={!f.name.trim() || !f.url.trim()}>{link ? "Save" : <><Plus />Add tile</>}</Button></>}>
    <form onSubmit={save} className="flex flex-col gap-4">
      <FormGrid>
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} autoFocus placeholder="e.g. Home Assistant" /></Field>
        <Field label="Address"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} maxLength={500} placeholder="https://app.example.com" autoComplete="off" /></Field>
        <Field label="Note (optional)"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={120} placeholder="What it's for" /></Field>
      </FormGrid>
      <ErrorText msg={error} />
      <button type="submit" className="hidden" />
    </form>
  </FormPanel>;
}

export default function Apps() {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Link | "new" | null>(null);
  const [error, setError] = useState("");
  const load = () => api<{ links: Link[] }>("GET", "/api/links").then((r) => setLinks(r.links), (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, []);

  const domain = parentDomain();
  const missing = domain && links ? STORE.filter((s) => !links.some((l) => host(l.url) === `${s.sub}.${domain}`)) : [];
  const addStore = async () => {
    try {
      for (const s of missing) await api("POST", "/api/links", { name: s.name, url: `https://${s.sub}.${domain}`, note: t(s.note), icon: s.icon });
      notify(`${missing.length} app${missing.length === 1 ? "" : "s"} added`); await load();
    } catch (e) { notify(errorText(e), true); await load(); }
  };
  const move = async (i: number, d: number) => {
    if (!links) return;
    const next = [...links]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x!);
    setLinks(next);
    try { await api("PUT", "/api/links-order", { ids: next.map((l) => l.id) }); } catch (e) { notify(errorText(e), true); await load(); }
  };

  return <>
    <PageHeader title="Your apps" description="Open any of your apps from anywhere. Each tile goes to the app's own address."
      action={<>
        {links && links.length > 0 && <Button variant={editing ? "default" : "outline"} onClick={() => setEditing(!editing)}>{editing ? <><Check />Done</> : <><Pencil />Edit</>}</Button>}
        <Button variant={editing ? "outline" : "default"} onClick={() => setForm("new")}><Plus />Add a tile</Button>
      </>} />
    {form && <LinkForm link={form === "new" ? null : form} onClose={() => setForm(null)} onSaved={() => void load()} />}
    <div className="flex flex-col gap-4">
      <ErrorText msg={error} />
      {missing.length > 0 && <Section title={<><Sparkles className="size-4" />Add your umbrel-apps</>} description={`Adds ${missing.map((m) => m.name).join(", ")} at ${missing.map((m) => `${m.sub}.${domain}`).join(", ")}. Each must be published through your tunnel at that address.`}>
        <Button onClick={() => void addStore()}><Plus />{missing.length === 1 ? t("Add {x}", { x: missing[0]!.name }) : missing.length === STORE.length ? t("Add all {n}", { n: missing.length }) : t("Add these {n}", { n: missing.length })}</Button>
      </Section>}
      {links === null ? <Loading />
        : !links.length ? <Section title="No tiles yet"><EmptyState icon={LayoutGrid} title="Add your first app" action={<Button onClick={() => setForm("new")}><Plus />Add a tile</Button>}>Add an app's address and it shows up here as a tile.</EmptyState></Section>
        : <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{links.map((l, i) => {
          const url = safe(l.url);
          const body = <><TileIcon l={l} /><span className="mt-1 line-clamp-1 font-semibold">{l.name}</span>
            <span className="line-clamp-2 text-xs text-muted-foreground">{l.note || host(l.url)}</span></>;
          return <div key={l.id} className="relative flex flex-col rounded-xl border bg-card">
            {editing || !url
              ? <div className="flex flex-1 flex-col items-center gap-1 p-4 text-center">{body}</div>
              : <a href={url} target="_blank" rel="noopener noreferrer" className="group flex flex-1 flex-col items-center gap-1 rounded-xl p-4 text-center transition-colors hover:bg-secondary/40">
                {body}<ExternalLink className="absolute top-3 right-3 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" /></a>}
            {editing && <div className="flex items-center justify-center gap-0.5 border-t p-1.5">
              <Button size="icon" variant="ghost" className="size-8" aria-label="Move left" disabled={i === 0} onClick={() => void move(i, -1)}><ArrowUp className="-rotate-90" /></Button>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Move right" disabled={i === links.length - 1} onClick={() => void move(i, 1)}><ArrowDown className="-rotate-90" /></Button>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Edit" onClick={() => setForm(l)}><Pencil /></Button>
              <Button size="icon" variant="ghost" className="size-8 hover:text-destructive" aria-label="Remove" onClick={async () => { try { await api("DELETE", `/api/links/${l.id}`); await load(); } catch (e) { notify(errorText(e), true); } }}><Trash2 /></Button>
            </div>}
          </div>;
        })}</div>}
    </div>
  </>;
}
