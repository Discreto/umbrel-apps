/** Tags on transactions: the chips, picking them for one transaction or for everything a search finds, and what each adds up to. */
import type { Tag, TagTotal } from "@finances/shared";
import { Minus, Plus, Tag as TagIcon, Tags, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { BarList, ConfirmButton, FormPanel, Section } from "@/components/finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, qs } from "@/lib/api";
import { dateRange, money } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

export const loadTags = (range: { start?: string; end?: string } = {}) => api<{ tags: TagTotal[] }>(`/tags?${qs(range)}`).then((r) => r.tags);

const Dot = ({ color }: { color: string }) => <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />;

export function TagChip({ tag, onRemove }: { tag: Tag; onRemove?: () => void }) {
  return <span className="tag-chip inline-flex h-[22px] max-w-full items-center gap-1.5 rounded-full border bg-card px-2 text-xs font-medium whitespace-nowrap">
    <Dot color={tag.color} /><span className="truncate" translate="no">{tag.name}</span>
    {onRemove && <button type="button" className="-mr-1 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={t("Remove {x}", { x: tag.name })} onClick={onRemove}><X className="size-3" /></button>}</span>;
}

/** A button that opens the list of tags: pick one, or type a new name. `onRemove` also shows a minus, to take a tag off. */
export function TagMenu({ tags, onPick, onRemove, onCreated, children, align = "start" }:
  { tags: Tag[]; onPick: (tagId: number) => Promise<void>; onRemove?: (tagId: number) => Promise<void>; onCreated: () => Promise<unknown>; children: ReactNode; align?: "start" | "end" }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const name = q.trim().replace(/\s+/g, " "), shown = tags.filter((x) => x.name.toLowerCase().includes(name.toLowerCase()));
  const isNew = !!name && !tags.some((x) => x.name.toLowerCase() === name.toLowerCase());
  const close = (o: boolean) => { setOpen(o); if (!o) setQ(""); };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); close(false); } catch (e) { toast(t((e as Error).message), true); } finally { setBusy(false); }
  };
  const create = () => run(async () => { const { id } = await api<{ id: number }>("/tags", { method: "POST", json: { name } }); await onCreated(); await onPick(id); });
  return <Popover open={open} onOpenChange={close}>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent align={align} className="w-64 p-0">
      <input autoFocus value={q} maxLength={40} onChange={(e) => setQ(e.target.value)} placeholder={t("Find or create a tag")} aria-label={t("Find or create a tag")}
        className="h-10 w-full border-b bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
        onKeyDown={(e) => { if (e.key !== "Enter") return; e.preventDefault(); if (isNew) void create(); else if (name && shown[0]) { const id = shown[0].id; void run(() => onPick(id)); } }} />
      <div className="max-h-64 overflow-y-auto p-1">
        {shown.map((x) => <div key={x.id} className="flex items-center rounded-md hover:bg-accent">
          <button type="button" disabled={busy} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm" onClick={() => void run(() => onPick(x.id))}><Dot color={x.color} /><span className="truncate" translate="no">{x.name}</span></button>
          {onRemove && <button type="button" disabled={busy} className="shrink-0 rounded-md p-2 text-muted-foreground hover:text-foreground" aria-label={t("Remove {x}", { x: x.name })} title={t("Take off")} onClick={() => void run(() => onRemove(x.id))}><Minus className="size-4" /></button>}
        </div>)}
        {isNew && <button type="button" disabled={busy} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent" onClick={() => void create()}><Plus className="size-4 shrink-0" /><span className="truncate">{t("Create")} <b translate="no">{name}</b></span></button>}
        {!shown.length && !isNew && <p className="px-2 py-4 text-center text-sm text-muted-foreground">{t("No more tags. Type a name to make one.")}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}

/** The tags of one transaction, in its details. */
export function TagEditor({ transactionId, tagIds, tags, onChanged, onTagsChanged }:
  { transactionId: number; tagIds: number[]; tags: Tag[]; onChanged: (ids: number[]) => void; onTagsChanged: () => Promise<unknown> }) {
  const toast = useToast();
  const save = async (ids: number[]) => { await api(`/transactions/${transactionId}/tags`, { method: "PUT", json: { tagIds: ids } }); onChanged(ids); void onTagsChanged(); };
  const mine = tags.filter((x) => tagIds.includes(x.id));
  return <div className="grid content-start gap-2 text-sm font-medium"><span className="leading-none">{t("Tags")}</span>
    <div className="flex min-h-9 flex-wrap items-center gap-1.5">
      {mine.map((x) => <TagChip key={x.id} tag={x} onRemove={() => void save(tagIds.filter((i) => i !== x.id)).catch((e) => toast(t((e as Error).message), true))} />)}
      <TagMenu tags={tags.filter((x) => !tagIds.includes(x.id))} onPick={(id) => save([...tagIds, id])} onCreated={onTagsChanged}><Button type="button" size="sm" variant="outline"><Plus />{t("Add tag")}</Button></TagMenu>
    </div></div>;
}

const spent = (x: TagTotal) => (x.spentCents >= 0 ? t("{x} spent", { x: money(x.spentCents) }) : t("{x} received", { x: money(-x.spentCents) }));

/** Rename, recolour and delete tags, with what each adds up to over all your transactions. */
export function TagsForm({ tags, onClose, onChanged, onOpen }: { tags: TagTotal[]; onClose: () => void; onChanged: () => Promise<unknown>; onOpen: (tagId: number) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  // a fixed order while you edit
  const rows = [...tags].sort((a, b) => a.name.localeCompare(b.name));
  const run = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); await onChanged(); toast(done); return true; } catch (e) { toast(t((e as Error).message), true); return false; }
  };
  const save = (x: TagTotal, change: Partial<Tag>) => run(() => api(`/tags/${x.id}`, { method: "PUT", json: { name: x.name, color: x.color, ...change } }), t("Tag saved"));
  const add = async () => { if (name.trim() && await run(() => api("/tags", { method: "POST", json: { name } }), t("Tag added"))) setName(""); };
  return <FormPanel title={t("Tags")} description={t("Your own labels, next to the category. A transaction can have several, such as a holiday and a person.")} onClose={onClose}
    footer={<Button variant="ghost" onClick={onClose}>{t("Close")}</Button>}>
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}><Input type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Holiday 2027")} aria-label={t("New tag")} /><Button type="submit" disabled={!name.trim()}><Plus />{t("Add")}</Button></form>
    {rows.length > 0 && <ul className="max-h-[50vh] divide-y overflow-y-auto">{rows.map((x) => <li key={x.id} className="flex items-center gap-2 py-2.5">
      <input key={x.color} type="color" aria-label={t("Colour")} defaultValue={x.color} className="mt-0.5 size-7 shrink-0 cursor-pointer self-start rounded-md border-0 bg-transparent p-0" onBlur={(e) => { if (e.target.value !== x.color) void save(x, { color: e.target.value }); }} />
      <div className="min-w-0 flex-1"><Input key={x.name} type="text" maxLength={40} translate="no" aria-label={t("Name")} className="h-8" defaultValue={x.name} onBlur={(e) => { const el = e.target; if (el.value.trim() !== x.name) void save(x, { name: el.value }).then((ok) => { if (!ok) el.value = x.name; }); }} />
        <button type="button" disabled={!x.count} className="mt-1 block max-w-full truncate pl-1 text-left text-xs text-muted-foreground enabled:hover:text-foreground" onClick={() => onOpen(x.id)}>{x.count ? <>{plural(x.count, "{n} transaction", "{n} transactions")} · <span className="privacy-sensitive">{spent(x)}</span>{x.first && x.last && <span className="max-sm:hidden"> · {dateRange(x.first, x.last)}</span>}</> : t("Not used yet")}</button></div>
      <ConfirmButton className="self-start" confirmText="Sure?" onConfirm={() => void run(() => api(`/tags/${x.id}`, { method: "DELETE" }), t("Tag deleted"))}>{t("Delete")}</ConfirmButton></li>)}</ul>}
  </FormPanel>;
}

/** On the Overview: what each tag cost in the period. Hidden until a tag is used. */
export function TagSection({ start, end, onOpen }: { start: string; end: string; onOpen: (tagId: number) => void }) {
  const [tags, setTags] = useState<TagTotal[]>([]);
  useEffect(() => { loadTags({ start, end }).then(setTags, () => {}); }, [start, end]);
  const used = tags.filter((x) => x.count && x.spentCents > 0);
  if (!used.length) return null;
  return <Section title={<><Tags className="size-4" />{t("Tags")}</>} description={t("What each tag cost in this period. A payment with two tags counts in both.")}>
    <BarList totalCents={0} items={used.map((x) => ({ key: String(x.id), amountCents: x.spentCents, color: x.color, label: <><TagIcon className="size-4 shrink-0" style={{ color: x.color }} /><span translate="no">{x.name}</span></>, onClick: () => onOpen(x.id) }))} />
  </Section>;
}
