/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  The APIs menu: the outside services an app can use, each folded to one line with its state (StreamScout's
 *  "Data sources and keys" look). "Add an API" opens the app's catalog of services it supports, grouped by
 *  what they are for; picking one adds its row, where the key is pasted. Keys are never shown again: the
 *  server only says whether one is saved (and its last four characters). */
import { ChevronDown, ExternalLink, KeyRound, Plus, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ConfirmButton, Field, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One service in an app's catalog. Texts are English; the app's pt.ts holds their Portuguese. */
export interface ApiDef {
  id: string;
  name: string;
  /** what it is for, e.g. "Web search"; the catalog is grouped by it */
  group: string;
  /** one sentence: what the app uses it for */
  what: string;
  /** where to get a key */
  how: string;
  /** the provider's page for a key (a fixed https address) */
  link?: string;
  placeholder?: string;
  /** the app can't work without it: always listed */
  required?: boolean;
  /** extra settings under the key (e.g. a model), shown when the row is open */
  extra?: ReactNode;
}
export interface ApiStatus { keySet: boolean; keyHint?: string; /** shown as a note, e.g. "Used for web research" */ use?: string; /** the key came from MyKeys */ shared?: boolean }

/** MyKeys, when it looks after this app's keys: managed = add and change them there; port = where its page opens at home. */
export interface MyKeysInfo { managed: boolean; port: number }
/** One small question to a service, to see whether the key works there; throws with the reason when it doesn't. */
export type CheckKey = (id: string) => Promise<void>;
/** MyKeys' page on this server, when this page is open at home (http and no tunnel in between), else null. */
export const myKeysUrl = (m?: MyKeysInfo | null) => (m?.port && location.protocol === "http:" ? `http://${location.hostname}:${m.port}` : null);

export function ApiMenu({ catalog, status, onSave, onRemove, canEdit = true, title = "APIs", description, readOnlyText, myKeys, checks, onCheck, emptyText, pickText }: {
  catalog: ApiDef[];
  status: Record<string, ApiStatus | undefined>;
  onSave: (id: string, key: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  canEdit?: boolean;
  title?: string;
  description?: ReactNode;
  /** shown instead of the rows' key fields to people who can't change keys */
  readOnlyText?: string;
  /** set when the app can get its keys from MyKeys: the menu then only shows what it has */
  myKeys?: MyKeysInfo | null;
  /** the services that can be checked with their key from MyKeys (RapidAPI: one key, but a subscription for each service) */
  checks?: string[];
  onCheck?: CheckKey;
  emptyText?: string;
  /** under the catalog's title */
  pickText?: string;
}) {
  const [added, setAdded] = useState<string[]>([]);
  // a required API without a key starts open, so its key field is the first thing seen
  const [openId, setOpenId] = useState<string | null>(() => catalog.find((a) => a.required && !status[a.id]?.keySet)?.id ?? null);
  const [picking, setPicking] = useState(false);
  const listed = catalog.filter((a) => a.required || status[a.id]?.keySet || added.includes(a.id));
  const add = (id: string) => { setAdded((x) => (x.includes(id) ? x : [...x, id])); setOpenId(id); setPicking(false); };
  if (myKeys?.managed) return <ManagedKeys catalog={catalog} status={status} title={title} url={canEdit ? myKeysUrl(myKeys) : null} checks={canEdit ? checks : undefined} onCheck={onCheck} />;
  return <Section title={<><KeyRound className="size-4" />{t(title)}</>} description={description}
    action={canEdit ? <Button size="sm" variant="outline" onClick={() => setPicking(true)}><Plus />{t("Add an API")}</Button> : undefined}>
    {listed.length ? <div className="api-menu flex flex-col divide-y overflow-hidden rounded-lg border">
      {listed.map((a) => <ApiRow key={a.id} api={a} st={status[a.id]} open={openId === a.id} onToggle={() => setOpenId(openId === a.id ? null : a.id)}
        canEdit={canEdit} readOnlyText={readOnlyText} onSave={(k) => onSave(a.id, k)}
        onRemove={async () => { await onRemove(a.id); setAdded((x) => x.filter((i) => i !== a.id)); setOpenId(null); }} />)}
    </div> : <p className="text-sm text-muted-foreground">{t(canEdit ? emptyText ?? "No APIs added yet. Add one from the list of services this app can use." : "No APIs added yet.")}</p>}
    {picking && <ApiCatalog catalog={catalog} status={status} added={listed.map((a) => a.id)} text={pickText} onPick={add} onClose={() => setPicking(false)} />}
  </Section>;
}

/** The keys this app has from MyKeys, to look at: they are added, changed and removed there. */
function ManagedKeys({ catalog, status, title, url, checks, onCheck }: { catalog: ApiDef[]; status: Record<string, ApiStatus | undefined>; title: string; url: string | null; checks?: string[]; onCheck?: CheckKey }) {
  const has = catalog.filter((a) => status[a.id]?.keySet);
  return <Section title={<><KeyRound className="size-4" />{t(title)}</>} description={t("Your keys are in MyKeys. Add or change them there, and this app has them within a minute.")}
    action={url ? <Button size="sm" variant="outline" asChild><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Open MyKeys")}</a></Button> : undefined}>
    {has.length ? <div className="api-menu flex flex-col divide-y overflow-hidden rounded-lg border">{has.map((a) => <div key={a.id} className="api-row flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1"><span className="block truncate"><span className="font-medium" translate="no">{a.name}</span> <span className="text-sm text-muted-foreground">· {t(a.group)}</span></span>
        <span className="block text-sm text-muted-foreground">{t(a.what)}{status[a.id]?.use ? ` ${t(status[a.id]!.use!)}` : ""}</span>
        {onCheck && checks?.includes(a.id) && <KeyCheck run={() => onCheck(a.id)} />}</span>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", status[a.id]?.shared ? "bg-positive/10 text-positive" : "bg-muted text-muted-foreground")}>{t(status[a.id]?.shared ? "From MyKeys" : "Confirm in MyKeys")}</span>
    </div>)}</div> : <p className="text-sm text-muted-foreground">{t("MyKeys has no key for this app yet.")}</p>}
  </Section>;
}

/** Whether the key works for this app's service, asked only when someone presses it: it can count towards a plan. */
function KeyCheck({ run }: { run: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [says, setSays] = useState<{ ok: boolean; text: string } | null>(null);
  const check = async () => { setBusy(true); setSays(null); try { await run(); setSays({ ok: true, text: "The key works for this service." }); } catch (e) { setSays({ ok: false, text: (e as Error).message }); } setBusy(false); };
  return <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1"><Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>{t(busy ? "Checking…" : "Check the key")}</Button>
    <span role="status" className={cn("text-sm", says?.ok ? "text-positive" : "text-destructive")}>{says ? t(says.text) : ""}</span></span>;
}

/** One API: folded to a line with its state; open it to paste, replace or remove the key. */
function ApiRow({ api: a, st, open, onToggle, canEdit, readOnlyText, onSave, onRemove }:
  { api: ApiDef; st?: ApiStatus; open: boolean; onToggle: () => void; canEdit: boolean; readOnlyText?: string; onSave: (key: string) => Promise<void>; onRemove: () => Promise<void> }) {
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const saved = !!st?.keySet;
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(""); try { await f(); setKey(""); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return <div className="api-row">
    <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/40" aria-expanded={open} onClick={onToggle}>
      <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
      <span className="min-w-0 truncate"><span className="font-medium" translate="no">{a.name}</span> <span className="text-sm text-muted-foreground">· {t(a.group)}</span></span>
      <span className={cn("ml-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", saved ? "bg-positive/10 text-positive" : a.required ? "bg-negative/10 text-negative" : "bg-muted text-muted-foreground")}>
        {saved ? t("Key saved") : a.required ? t("Required") : t("Not set")}</span>
    </button>
    {open && <div className="flex flex-col gap-3 px-4 pt-1 pb-4 pl-11">
      <p className="text-sm text-muted-foreground">{t(a.what)}{st?.use ? ` ${t(st.use)}` : ""}</p>
      {!canEdit ? <p className="text-sm text-muted-foreground">{t(readOnlyText ?? "An admin looks after the keys.")}</p> : <>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void run(() => onSave(key.trim())); }}>
          <Field label={t("{name} key", { name: a.name })} className="w-full max-w-xl"
            hint={<>{t(a.how)}{a.link && <> <a href={a.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">{t("Get a key")}<ExternalLink className="size-3" /></a></>}</>}>
            <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} maxLength={400}
              placeholder={saved ? t("Saved ({hint}). Paste a new key to replace it.", { hint: st?.keyHint || "…" }) : a.placeholder ?? t("Paste the key")} /></Field>
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <div className="flex flex-wrap items-center gap-2"><Button type="submit" disabled={busy || !key.trim()}>{t(saved ? "Replace key" : "Save key")}</Button>
            {saved && <ConfirmButton size="default" disabled={busy} confirmText="Click again to remove the key" onConfirm={() => void run(onRemove)}>{t("Remove key")}</ConfirmButton>}</div>
        </form>
        {a.extra}
      </>}
    </div>}
  </div>;
}

/** The list to add from: every API the app supports, grouped by what it is for, with a search box. */
function ApiCatalog({ catalog, status, added, text, onPick, onClose }:
  { text?: string; catalog: ApiDef[]; status: Record<string, ApiStatus | undefined>; added: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hits = catalog.filter((a) => !needle || [a.name, t(a.group), t(a.what)].some((s) => s.toLowerCase().includes(needle)));
    const out = new Map<string, ApiDef[]>();
    for (const a of hits) out.set(a.group, [...(out.get(a.group) ?? []), a]);
    return [...out.entries()];
  }, [catalog, q]);
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="api-catalog gap-4 sm:max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{t("Add an API")}</DialogTitle><DialogDescription>{t(text ?? "The services this app can use. Pick one, then paste its key.")}</DialogDescription></DialogHeader>
      <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find an API…")} aria-label={t("Find an API…")} /></div>
      <div className="-mx-1 flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-1">
        {groups.map(([g, list]) => <div key={g} className="flex flex-col gap-1.5">
          <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t(g)}</div>
          <div className="flex flex-col divide-y rounded-lg border">{list.map((a) => {
            const here = added.includes(a.id);
            return <div key={a.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium" translate="no">{a.name}</span><span className="block text-xs text-muted-foreground">{t(a.what)}</span></span>
              {here ? <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{t(status[a.id]?.keySet ? "Key saved" : "Added")}</span>
                : <Button size="sm" variant="outline" className="shrink-0" onClick={() => onPick(a.id)}><Plus />{t("Add")}</Button>}
            </div>;
          })}</div>
        </div>)}
        {!groups.length && <p className="py-4 text-center text-sm text-muted-foreground">{t("No API matches.")}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
