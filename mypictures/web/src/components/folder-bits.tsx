/** Folder pieces: the card (cover of its latest items), the side-panel tree, the folder picker and the name dialog. */
import { Archive, ChevronRight, Folder as FolderIcon, FolderInput, Heart, Images, Loader2, Share2, Trash2, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ErrorText, Field, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { fileUrl, listFolders, photosChanged, type Folder } from "@/lib/photos";
import { folderPath, useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

/** Folders, kept fresh when photos or folders change anywhere. */
export function useFolders() {
  const [data, setData] = useState<{ folders: Folder[]; notInFolder: number; total: number } | null>(null);
  useEffect(() => {
    const load = () => listFolders().then(setData, () => setData({ folders: [], notInFolder: 0, total: 0 }));
    void load();
    window.addEventListener("photos-changed", load);
    return () => window.removeEventListener("photos-changed", load);
  }, []);
  return data;
}

/** A folder someone else shared with you (shown under your folders and on Shared). */
export interface SharedFolder { id: string; name: string; owner: string; count: number; covers: string[]; canAdd: boolean }
/** Folders shared with you, kept fresh like your own. */
export function useSharedFolders() {
  const [data, setData] = useState<SharedFolder[] | null>(null);
  useEffect(() => {
    const load = () => api<{ folders: SharedFolder[] }>("GET", "/api/shared-folders").then((r) => setData(r.folders), () => setData([]));
    void load();
    window.addEventListener("photos-changed", load);
    return () => window.removeEventListener("photos-changed", load);
  }, []);
  return data;
}
/** The mark on a folder someone else shared with you: who shared it. */
export const SharedMark = ({ owner }: { owner: string }) => <span title={t("Shared with me by {x}", { x: owner })} className="absolute top-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs whitespace-nowrap text-white">
  <Share2 className="size-3 shrink-0" /><span className="truncate" translate="no">{owner}</span></span>;

/** "3 folders · 120 items": the items count everything inside, subfolders included. */
const countText = (f: Pick<Folder, "count" | "subfolders" | "total">) => {
  const n = f.total ?? f.count;
  return [f.subfolders ? plural(f.subfolders, "{n} folder", "{n} folders") : "", n || !f.subfolders ? plural(n, "{n} item", "{n} items") : ""].filter(Boolean).join(" · ");
};

export function FolderCard({ f, onOpen, note, badge }: { f: Pick<Folder, "name" | "count" | "subfolders" | "covers" | "sharedWith" | "total">; onOpen: () => void; note?: string; badge?: ReactNode }) {
  const covers = f.covers.slice(0, 4);
  return <button type="button" onClick={onOpen} className="group relative isolate flex flex-col overflow-hidden rounded-xl bg-card text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="relative aspect-[4/3] w-full bg-neutral-700">
      <span className={cn("absolute inset-0 grid gap-0.5", covers.length > 1 && "grid-cols-2", covers.length > 2 && "grid-rows-2")}>
      {covers.length ? covers.map((c, i) => <img key={c} src={fileUrl(c)} alt="" loading="lazy" className={cn("size-full min-h-0 object-cover", covers.length === 3 && i === 0 && "row-span-2")} />)
        : <span className="flex items-center justify-center text-white/60"><FolderIcon className="size-10" /></span>}</span>
      <span className="absolute inset-0 bg-linear-to-t from-black/75 via-black/15 to-transparent" />
      {badge}
      {!!f.sharedWith && <span className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white" title={t("Shared")}><Users className="size-3" />{f.sharedWith}</span>}
    </div>
    <div className="absolute inset-x-0 bottom-0 flex flex-col p-3 text-white sm:p-4">
      <span className="truncate text-base font-semibold tracking-tight sm:text-lg" translate="no">{f.name}</span>
      <span className="truncate text-xs text-white/80">{note ? `${note} · ` : ""}{countText(f)}</span>
    </div>
  </button>;
}

/** A folder's icon: its first cover photo (chosen or latest), or a folder outline when it's empty. */
export function FolderThumb({ f }: { f: Pick<Folder, "covers"> }) {
  return f.covers[0] ? <img src={fileUrl(f.covers[0])} alt="" loading="lazy" className="size-5 shrink-0 rounded object-cover" />
    : <span className="flex size-5 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground"><FolderIcon className="size-3.5" /></span>;
}

/** The tree in the side panel: All, Not in a folder, then your folders (open the ones on the way to where you are). */
export function FoldersPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const data = useFolders();
  const shared = useSharedFolders() ?? [];
  const folders = data?.folders ?? [];
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    // unfold the way to the folder you're in
    if (view !== "folder" || !id) return;
    const next = new Set(open);
    for (let cur = folders.find((f) => f.id === id); cur?.parentId; cur = folders.find((f) => f.id === cur!.parentId)) next.add(cur.parentId);
    setOpen(next);
  }, [view, id, folders.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // an item in several folders counts once
  const total = data?.total ?? 0;
  const row = (label: React.ReactNode, active: boolean, onClick: () => void, count?: number, depth = 0, toggle?: React.ReactNode) =>
    <div className={cn("flex items-center rounded-md hover:bg-accent", active && "bg-accent font-medium")} style={{ paddingLeft: depth * 14 }}>
      <span className="flex w-6 shrink-0 justify-center">{toggle}</span>
      <button type="button" onClick={() => { onClick(); onNavigate(); }} className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1.5 pr-2.5 text-left text-sm">
        <span className="truncate">{label}</span>{count !== undefined && <span className="text-muted-foreground tabular-nums">{count}</span>}
      </button>
    </div>;
  const branch = (parent: string | null, depth: number): React.ReactNode => folders.filter((f) => f.parentId === parent).map((f) => {
    const kids = folders.some((x) => x.parentId === f.id), isOpen = open.has(f.id);
    return <div key={f.id}>
      {row(<span className="flex min-w-0 items-center gap-2"><FolderThumb f={f} /><span className="truncate" translate="no">{f.name}</span></span>, view === "folder" && id === f.id, () => go(folderPath(f.id)), f.total ?? f.count, depth,
        kids && <button type="button" aria-label={isOpen ? t("Close") : t("Open")} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}
          className="rounded p-0.5 text-muted-foreground hover:text-foreground"><ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} /></button>)}
      {kids && isOpen && branch(f.id, depth + 1)}
    </div>;
  });
  return <div className="flex flex-col gap-4">
    <div className="px-1"><div className="text-sm text-muted-foreground">{t("Your gallery")}</div>
      <div className="text-2xl font-medium tabular-nums">{data ? plural(total, "{n} item", "{n} items") : "…"}</div></div>
    <div className="flex flex-col gap-0.5">
      {row(<span className="flex items-center gap-2"><Images className="size-4" />{t("All photos and videos")}</span>, view === "photos", () => go("photos"), total)}
      {(data?.notInFolder ?? 0) > 0 && row(<span className="flex items-center gap-2"><FolderInput className="size-4" />{t("Not in a folder")}</span>, view === "folder" && id === "none", () => go(folderPath(null)), data?.notInFolder)}
    </div>
    <div className="flex flex-col gap-0.5"><div className="eyebrow px-1 pb-1 text-muted-foreground">{t("Library")}</div>
      {row(<span className="flex items-center gap-2"><Heart className="size-4" />{t("Favourites")}</span>, view === "favourites", () => go("favourites"))}
      {row(<span className="flex items-center gap-2"><Archive className="size-4" />{t("Archive")}</span>, view === "archive", () => go("archive"))}
      {row(<span className="flex items-center gap-2"><Trash2 className="size-4" />{t("Trash")}</span>, view === "trash", () => go("trash"))}
    </div>
    {folders.length > 0 && <div className="flex flex-col gap-0.5"><div className="eyebrow px-1 pb-1 text-muted-foreground">{t("Folders")}</div>{branch(null, 0)}</div>}
    {shared.length > 0 && <div className="flex flex-col gap-0.5"><div className="eyebrow px-1 pb-1 text-muted-foreground">{t("Shared with me")}</div>
      {shared.map((f) => <div key={f.id}>{row(<span className="flex min-w-0 items-center gap-2" title={f.owner}><FolderThumb f={f} /><span className="truncate" translate="no">{f.name}</span>
        <Share2 className="size-3 shrink-0 text-muted-foreground" aria-label={t("Shared with me")} /></span>, view === "shared" && id === f.id, () => go(`shared/${f.id}`), f.count)}</div>)}</div>}
  </div>;
}

/** Pick a folder (or "not in a folder", unless `noNone`); folders listed as an indented tree. */
export function FolderPicker({ folders, value, onChange, exclude, noNone }: { folders: Folder[]; value: string | null; onChange: (id: string | null) => void; exclude?: string; noNone?: boolean }) {
  const items: { f: Folder; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => { for (const f of folders.filter((x) => x.parentId === parent && x.id !== exclude)) { items.push({ f, depth }); walk(f.id, depth + 1); } };
  walk(null, 0);
  const opt = (id: string | null, label: React.ReactNode, depth = 0) => <button key={id ?? "none"} type="button" onClick={() => onChange(id)} aria-pressed={value === id}
    className={cn("flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-sm hover:bg-accent", value === id && "bg-primary text-primary-foreground hover:bg-primary")} style={{ paddingLeft: 8 + depth * 16 }}>
    <FolderIcon className="size-4 shrink-0 opacity-70" /><span className="truncate">{label}</span></button>;
  return <div className="flex max-h-72 flex-col overflow-y-auto rounded-lg border p-1">
    {!noNone && opt(null, t("Not in a folder"))}
    {items.map(({ f, depth }) => opt(f.id, <span translate="no">{f.name}</span>, depth))}
  </div>;
}

/** New folder (inside `parentId`) or rename `folder`. */
export function FolderNameDialog({ parentId = null, folder, onClose, onDone }: { parentId?: string | null; folder?: Folder; onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState(folder?.name ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try {
      if (folder) { await api("PATCH", `/api/folders/${encodeURIComponent(folder.id)}`, { name: name.trim() }); onDone(folder.id); }
      else onDone((await api<{ id: string }>("POST", "/api/folders", { name: name.trim(), parentId })).id);
      photosChanged(); onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel title={folder ? t("Rename folder") : t("New folder")} onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !name.trim()} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{folder ? t("Save") : t("Create")}</Button></>}>
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label={t("Name")}><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder={t("e.g. Summer 2025")} /></Field>
    </form>
    <ErrorText msg={error} />
  </FormPanel>;
}
