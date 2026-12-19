/** What you can do with selected photos and videos: add to or move to a folder, share with people, make a link. */
import { Check, Copy, FolderInput, FolderPlus, Link2, Loader2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { listPeople, photosChanged, setInFolder, type Person } from "@/lib/photos";
import { FolderNameDialog, FolderPicker, useFolders } from "@/components/folder-bits";
import { notify } from "@/lib/toast";

/**
 * "add": put the items in one more folder (they stay where they are too). "move": out of every folder they're in
 * now, into the one you pick (or into none).
 */
export function MoveDialog({ ids, current, mode = "move", onClose, onDone }: { ids: string[]; current: string | null; mode?: "move" | "add"; onClose: () => void; onDone: () => void }) {
  const data = useFolders();
  const adding = mode === "add";
  const [target, setTarget] = useState<string | null>(adding ? null : current);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const move = async () => {
    setBusy(true); setError("");
    try {
      if (adding && target) await setInFolder(ids, target, true);
      else await api("POST", "/api/photos/move", { ids, folderId: target });
      notify(adding ? t("Added to the folder") : t("Moved")); photosChanged(); onDone(); onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel title={<>{adding ? <FolderPlus className="size-4" /> : <FolderInput className="size-4" />}{adding ? plural(ids.length, "Add {n} item to a folder", "Add {n} items to a folder") : plural(ids.length, "Move {n} item", "Move {n} items")}</>} onClose={onClose}
    description={adding ? t("A photo or video can be in several folders. These stay in the folders they're in now.") : t("These leave the folders they're in now and go only to the one you choose.")}
    footer={<><Button variant="ghost" onClick={() => setCreating(true)}><FolderPlus />{t("New folder")}</Button><span className="flex-1" />
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !data || (adding && !target)} onClick={() => void move()}>{busy && <Loader2 className="animate-spin" />}{adding ? t("Add here") : t("Move here")}</Button></>}>
    {data ? <FolderPicker folders={data.folders} value={target} onChange={setTarget} noNone={adding} /> : <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
    {creating && <FolderNameDialog parentId={target} onClose={() => setCreating(false)} onDone={(id) => setTarget(id)} />}
    <ErrorText msg={error} />
  </FormPanel>;
}

export function ShareDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { listPeople().then(setPeople, (e) => { setPeople([]); setError(errorText(e)); }); }, []);
  const send = async (share: boolean) => {
    setBusy(true); setError("");
    try {
      await api("POST", "/api/photos/share", { ids, people: [...chosen], share });
      notify(share ? t("Shared") : t("No longer shared")); photosChanged(); onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel title={<><Users className="size-4" />{plural(ids.length, "Share {n} photo", "Share {n} photos")}</>} onClose={onClose}
    description={t("People you share with see the photos under Shared. They can't change or delete them.")}
    footer={<><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
      <Button variant="outline" disabled={busy || !chosen.size} onClick={() => void send(false)}>{t("Stop sharing")}</Button>
      <Button disabled={busy || !chosen.size} onClick={() => void send(true)}>{t("Share")}</Button></>}>
    {people && !people.length ? <p className="text-sm text-muted-foreground">{t("No one else uses this app yet. The admin can add people in Settings → People.")}</p>
      : <div className="flex flex-col divide-y rounded-lg border">{(people ?? []).map((p) => <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
        <Checkbox checked={chosen.has(p.id)} onCheckedChange={(v) => setChosen((s) => { const n = new Set(s); if (v === true) n.add(p.id); else n.delete(p.id); return n; })} />
        <span translate="no">{p.name}</span></label>)}</div>}
    <ErrorText msg={error} />
  </FormPanel>;
}

/**
 * Share a whole folder with people: they see what's in it and below, now and later. View-only, unless "Can add" is
 * ticked for them: then they can upload into it too (what they add stays theirs; they can't change yours).
 */
export function FolderShareDialog({ folder, onClose }: { folder: { id: string; name: string }; onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [shared, setShared] = useState<Map<string, boolean>>(new Map());
  const [chosen, setChosen] = useState<Map<string, boolean>>(new Map());
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    Promise.all([listPeople(), api<{ people: (Person & { canAdd: boolean })[] }>("GET", `/api/folders/${encodeURIComponent(folder.id)}/sharing`)]).then(([all, now]) => {
      const m = new Map(now.people.map((p) => [p.id, p.canAdd]));
      setPeople(all); setShared(m); setChosen(new Map(m));
    }, (e) => { setPeople([]); setError(errorText(e)); });
  }, [folder.id]);
  // who is new or had "Can add" changed, by the value they get; and who is no longer ticked
  const toSet = [...chosen].filter(([id, add]) => shared.get(id) !== add);
  const drop = [...shared.keys()].filter((x) => !chosen.has(x));
  const save = async () => {
    setBusy(true); setError("");
    try {
      const base = `/api/folders/${encodeURIComponent(folder.id)}/share`;
      for (const canAdd of [false, true]) {
        const list = toSet.filter(([, a]) => a === canAdd).map(([id]) => id);
        if (list.length) await api("POST", base, { people: list, share: true, canAdd });
      }
      if (drop.length) await api("POST", base, { people: drop, share: false });
      notify(t("Saved")); photosChanged(); onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const tick = (id: string, on: boolean) => setChosen((s) => { const n = new Map(s); if (on) n.set(id, n.get(id) ?? false); else n.delete(id); return n; });
  const allowAdd = (id: string, on: boolean) => setChosen((s) => new Map(s).set(id, on));
  return <FormPanel title={<><Users className="size-4" />{t("Share folder")}</>} onClose={onClose}
    description={t("The people you tick see everything in this folder and its subfolders under Shared, including what you add later. With Can add, they can also upload photos and videos into it; they can never change or delete yours.")}
    footer={<><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
      <Button disabled={busy || (!toSet.length && !drop.length)} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></>}>
    {!people ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : !people.length ? <p className="text-sm text-muted-foreground">{t("No one else uses this app yet. The admin can add people in Settings → People.")}</p>
      : <div className="flex flex-col divide-y rounded-lg border">{people.map((p) => <div key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <Checkbox checked={chosen.has(p.id)} onCheckedChange={(v) => tick(p.id, v === true)} />
          <span className="truncate" translate="no">{p.name}</span></label>
        {chosen.has(p.id) && <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs whitespace-nowrap text-muted-foreground">
          <Checkbox checked={chosen.get(p.id) === true} onCheckedChange={(v) => allowAdd(p.id, v === true)} />{t("Can add")}</label>}
      </div>)}</div>}
    <ErrorText msg={error} />
  </FormPanel>;
}

const EXPIRY = [[1, "1 day"], [7, "1 week"], [30, "1 month"], [365, "1 year"], [0, "Never"]] as const;

export function LinkDialog({ ids = [], folder, onClose }: { ids?: string[]; folder?: { id: string; name: string }; onClose: () => void }) {
  const [f, setF] = useState({ title: "", expiresDays: 30, password: "", allowDownload: false });
  const [url, setUrl] = useState(""), [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [base, setBase] = useState("");
  // the Public address (Settings) is the one people outside your home can open; otherwise this one
  useEffect(() => { api<{ url: string }>("GET", "/api/settings/public-address").then((r) => setBase(r.url), () => setBase("")); }, []);
  const make = async () => {
    setBusy(true); setError("");
    try {
      const r = await api<{ token: string }>("POST", "/api/links", { ...(folder ? { folderId: folder.id } : { ids }), title: f.title.trim(), expiresDays: f.expiresDays, allowDownload: f.allowDownload, ...(f.password ? { password: f.password } : {}) });
      setUrl(`${base ? base.replace(/\/+$/, "") + "/" : location.origin + location.pathname}#s/${r.token}`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); } };
  return <FormPanel title={<><Link2 className="size-4" />{folder ? t("Link to this folder") : plural(ids.length, "Link to {n} photo", "Link to {n} photos")}</>} onClose={onClose}
    description={url ? t("Copy the link now: for your safety it can't be shown again. You can stop it any time under Shared → My links.") : folder ? t("Anyone with the link can see what's in this folder and its subfolders, including what you add later, until it expires or you stop it.") : t("Anyone with the link can see these photos, until it expires or you stop it.")}
    footer={url ? <Button onClick={onClose}>{t("Done")}</Button>
      : <><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy} onClick={() => void make()}>{busy && <Loader2 className="animate-spin" />}{t("Make link")}</Button></>}>
    {url ? <div className="flex flex-col gap-2">
      <div className="flex gap-2"><Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} translate="no" />
        <Button variant="secondary" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? t("Copied") : t("Copy")}</Button></div>
      <p className="text-xs text-muted-foreground">{base ? t("The link uses your Public address, so it opens from anywhere.") : t("The link works where this app can be opened. For people outside your home, set the Public address in Settings and open the app through it.")}</p>
    </div> : <>
      <FormGrid>
        <Field label={t("Title")} className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} placeholder={t("e.g. Summer in Porto")} /></Field>
        <Field label={t("Expires after")}><NativeSelect value={String(f.expiresDays)} onChange={(e) => setF({ ...f, expiresDays: Number(e.target.value) })}>
          {EXPIRY.map(([v, l]) => <NativeSelectOption key={v} value={String(v)}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
        <Field label={t("Password (optional)")} hint={t("At least 6 characters")}><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" maxLength={128} /></Field>
      </FormGrid>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.allowDownload} onCheckedChange={(v) => setF({ ...f, allowDownload: v === true })} />{t("Allow downloading the originals")}</label>
    </>}
    <ErrorText msg={error} />
  </FormPanel>;
}
