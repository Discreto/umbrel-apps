/** Your apps as tiles: each opens its own address in a new tab. Add the umbrel-apps store apps with one click,
 *  or any other address; rename, reorder and remove in edit mode. */
import { ArrowDown, ArrowUp, Check, ExternalLink, LayoutGrid, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { EmptyState, ErrorText, Field, FormGrid, FormPanel, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Link { id: string; name: string; url: string; note: string; icon: string; position: number }
/** Apps the Launcher knows (server/src/catalogue.ts): "auto" ones are added by themselves, once each. */
interface KnownApp { icon: string; name: string; sub: string; note: string; auto: boolean; formerly?: string[]; formerlySub?: string }
interface Catalogue { apps: KnownApp[]; autoAdd: boolean; seen: string[] }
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
  const [cat, setCat] = useState<Catalogue | null>(null);
  const synced = useRef(false);
  const tileFor = (a: KnownApp) => ({ name: a.name, url: `https://${a.sub}.${domain}`, note: t(a.note), icon: a.icon });
  const has = (list: Link[], a: KnownApp) => list.some((l) => host(l.url) === `${a.sub}.${domain}`);
  // new apps of this store (and Umbrel itself) are added once; a tile you remove stays removed
  useEffect(() => {
    if (!links || !domain || synced.current) return;
    synced.current = true;
    void (async () => {
      const c = await api<Catalogue>("GET", "/api/catalogue").catch(() => null);
      if (!c) return;
      setCat(c);
      // an app that moved address (mypictures → mygallery): its tile follows to the new address
      let moved = 0;
      for (const a of c.apps) if (a.formerlySub) for (const l of links) if (host(l.url) === `${a.formerlySub}.${domain}` && !has(links, a)) {
        await api("PATCH", `/api/links/${l.id}`, { url: `https://${a.sub}.${domain}`, ...(a.formerly?.includes(l.name) ? { name: a.name, note: t(a.note) } : {}) }).then(() => { moved++; l.url = `https://${a.sub}.${domain}/`; }, () => undefined);
      }
      const auto = c.apps.filter((a) => a.auto);
      const todo = c.autoAdd ? auto.filter((a) => !c.seen.includes(a.sub) && !has(links, a)) : [];
      const added: string[] = [];
      for (const a of todo) { try { await api("POST", "/api/links", tileFor(a)); added.push(a.name); } catch { /* shown as missing below */ } }
      const present = auto.filter((a) => has(links, a) || added.includes(a.name)).map((a) => a.sub);
      if (present.some((x) => !c.seen.includes(x))) await api("POST", "/api/catalogue/seen", { subs: present }).catch(() => undefined);
      // an app that was renamed (MyPictures → MyGallery): its tile follows, unless you named it yourself
      let renamed = 0;
      for (const a of c.apps) for (const l of links) if (host(l.url) === `${a.sub}.${domain}` && a.formerly?.includes(l.name)) {
        await api("PATCH", `/api/links/${l.id}`, { name: a.name, note: t(a.note) }).then(() => renamed++, () => undefined);
      }
      if (added.length) notify(t("Added: {x}", { x: added.join(", ") }));
      if (added.length || renamed || moved) await load();
      setCat({ ...c, seen: [...new Set([...c.seen, ...present])] });
    })();
  }, [links, domain]); // eslint-disable-line react-hooks/exhaustive-deps
  const missing = cat && links && domain ? cat.apps.filter((a) => !has(links, a)) : [];
  const addApps = async (list: KnownApp[]) => {
    let n = 0;
    for (const a of list) { try { await api("POST", "/api/links", tileFor(a)); n++; } catch (e) { notify(errorText(e), true); } }
    if (n) notify(plural(n, "{n} app added", "{n} apps added"));
    await api("POST", "/api/catalogue/seen", { subs: list.filter((a) => a.auto).map((a) => a.sub) }).catch(() => undefined);
    await load();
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
      {missing.length > 0 && <Section title={<><Sparkles className="size-4" />{t("More apps")}</>}
        description={t("Each must be published through your tunnel at its address (for example {x}).", { x: `${missing[0]!.sub}.${domain}` })}
        action={missing.length > 1 && <Button size="sm" onClick={() => void addApps(missing)}><Plus />{t("Add all {n}", { n: missing.length })}</Button>}>
        <div className="flex flex-wrap gap-2">{missing.map((a) => <Button key={a.sub} variant="outline" onClick={() => void addApps([a])} title={`${a.sub}.${domain}`}>
          <img src={`/icons/${a.icon}.svg`} alt="" className="size-5 rounded-md" />{a.name}</Button>)}</div>
      </Section>}
      {!domain && links && <p className="text-sm text-muted-foreground">{t("Open the Launcher through its own address (e.g. apps.example.com) to add your apps with one click.")}</p>}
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
