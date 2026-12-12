/**
 * The list's columns for one collection: which ones show and in what order, and the collection's own fields
 * (e.g. "Country", "Year": they appear in the item form and can be a column). Saved on the Umbrel, per collection.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { BUILTIN_COLUMNS, GROUPS, groupOf, type CollectionInfo } from "@/lib/collections";
import { t } from "@/lib/i18n";

const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t("Something went wrong."));

export function ColumnsDialog({ collection, onClose, onChanged }: { collection: CollectionInfo; onClose: () => void; onChanged: (c: CollectionInfo) => void }) {
  const [c, setC] = useState(collection);
  const [newField, setNewField] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(collection.fields.map((f) => [f.id, f.name])));
  const base = `/api/collections/${encodeURIComponent(c.id)}`;
  const label = (key: string) => key.startsWith("f:") ? c.fields.find((f) => `f:${f.id}` === key)?.name ?? "" : t(BUILTIN_COLUMNS.find(([k]) => k === key)?.[1] ?? key);
  // topic by topic (as the list shows them): the shown columns in their order, then the rest
  const all = [...c.columns, ...[...BUILTIN_COLUMNS.map(([k]) => k), ...c.fields.map((f) => `f:${f.id}`)].filter((k) => !c.columns.includes(k))];
  const topics = GROUPS.map((g) => ({ ...g, keys: all.filter((k) => groupOf(k) === g.id) })).filter((g) => g.keys.length);
  const run = async (fn: () => Promise<{ collection: CollectionInfo }>) => {
    setBusy(true); setError("");
    try { const r = await fn(); setC(r.collection); setNames(Object.fromEntries(r.collection.fields.map((f) => [f.id, f.name]))); onChanged(r.collection); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const setColumns = (columns: string[]) => run(() => api("PATCH", base, { columns }));
  const toggle = (k: string, on: boolean) => setColumns(on ? [...c.columns, k] : c.columns.filter((x) => x !== k));
  /** Up or down within its topic: swaps places with the shown column of the same topic before or after it. */
  const sameTopic = (k: string) => c.columns.filter((x) => groupOf(x) === groupOf(k));
  const move = (k: string, by: -1 | 1) => {
    const peers = sameTopic(k), other = peers[peers.indexOf(k) + by];
    if (!other) return;
    const n = [...c.columns], i = n.indexOf(k), j = n.indexOf(other); [n[i], n[j]] = [n[j]!, n[i]!]; void setColumns(n);
  };

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-h-[90vh] gap-4 overflow-y-auto sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{t("Columns and fields")}</DialogTitle>
        <DialogDescription>{t("Choose what the list shows for this collection, and in what order within each topic. Name and photo always show.")}</DialogDescription></DialogHeader>
      <div className="flex flex-col overflow-hidden rounded-lg border">
        {topics.map((g) => <section key={g.id} aria-label={t(g.title)} className="border-b last:border-b-0">
          <h3 className="bg-container-inset px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t(g.title)}</h3>
          <div className="flex flex-col divide-y border-t">
            {g.keys.map((k) => { const on = c.columns.includes(k), peers = sameTopic(k), i = peers.indexOf(k); return <div key={k} className="flex min-h-11 items-center gap-3 px-3 py-1.5 text-sm">
              <Checkbox checked={on} disabled={busy} onCheckedChange={(v) => void toggle(k, v === true)} aria-label={label(k)} />
              <span className="min-w-0 flex-1 truncate" translate={k.startsWith("f:") ? "no" : undefined}>{label(k)}</span>
              {on && <span className="flex gap-0.5">
                <Button size="icon" variant="ghost" className="size-7" disabled={busy || i === 0} onClick={() => move(k, -1)} title={t("Move up")} aria-label={t("Move up")}><ArrowUp /></Button>
                <Button size="icon" variant="ghost" className="size-7" disabled={busy || i === peers.length - 1} onClick={() => move(k, 1)} title={t("Move down")} aria-label={t("Move down")}><ArrowDown /></Button></span>}
            </div>; })}
          </div>
        </section>)}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("Fields of this collection")}</h3>
        <p className="text-sm text-muted-foreground">{t("Add what matters for these items, e.g. Country, Year or Series. They appear in the item form.")}</p>
        {c.fields.map((f) => <div key={f.id} className="flex items-center gap-2">
          <Input value={names[f.id] ?? ""} maxLength={40} onChange={(e) => setNames((n) => ({ ...n, [f.id]: e.target.value }))} aria-label={t("Field name")}
            onBlur={() => { const v = (names[f.id] ?? "").trim(); if (v && v !== f.name) void run(() => api("PATCH", `${base}/fields/${f.id}`, { name: v })); }} />
          <ConfirmButton confirmText={t("Remove the field and its values?")} onConfirm={() => void run(() => api("DELETE", `${base}/fields/${f.id}`))}><Trash2 />{t("Remove")}</ConfirmButton>
        </div>)}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = newField.trim(); if (!v) return; void run(async () => { const r = await api<{ collection: CollectionInfo }>("POST", `${base}/fields`, { name: v }); setNewField(""); return r; }); }}>
          <Input value={newField} onChange={(e) => setNewField(e.target.value)} maxLength={40} placeholder={t("e.g. Country")} aria-label={t("New field")} />
          <Button type="submit" variant="secondary" disabled={busy || !newField.trim() || c.fields.length >= 12}><Plus />{t("Add field")}</Button>
        </form>
      </div>
      <ErrorText msg={error} />
      <DialogFooter><Button onClick={onClose}>{t("Done")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
