/**
 * Your photos and videos: all of them (#photos, with "On this day" and search), your folders (#folders), one folder
 * with its subfolders (#folder/<id>, or #folder/none for those in no folder), or your favourites, archive and trash.
 * Upload into where you are, filter by year, select many to move, share, link, favourite, archive or delete, and
 * open one full size.
 */
import { Archive, ArchiveRestore, Folder, FolderInput, Heart, RotateCcw, Search, FolderMinus, FolderPlus, ImageIcon, ImagePlus, Images, Link2, Loader2, MoreHorizontal, Pencil, Trash2, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderCard, FolderNameDialog, SharedMark, useFolders, useSharedFolders } from "@/components/folder-bits";
import { useAddRequest } from "@/components/kit/app-shell";
import { ConfirmButton, EmptyState, FormPanel, Loading, PageHeader } from "@/components/kit/blocks";
import { FolderShareDialog, LinkDialog, MoveDialog, ShareDialog } from "@/components/photo-actions";
import { Chip, PhotoGrid, Viewer } from "@/components/photo-bits";
import { PhotoDetails } from "@/components/photo-details";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { plural, t } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { IMAGE_TYPES, VIDEO_TYPES, fileUrl, listMemories, listPhotos, pathOf, photosChanged, setArchived, setCover, setFavourite, setInFolder, uploadPhoto, uploadVideo, type Photo, type PhotoList, type YearCount } from "@/lib/photos";
import { folderPath, useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** "15 photos", or "14 photos · 1 video" when some are videos. */
const countText = (total: number, videos: number) => (videos ? `${plural(total - videos, "{n} photo", "{n} photos")} · ${plural(videos, "{n} video", "{n} videos")}` : plural(total, "{n} photo", "{n} photos"));

export default function Photos({ id }: { id: string }) {
  const { go, view } = useNav();
  const folders = useFolders();
  // folders others shared with you, shown below yours on Folders with a mark
  const shared = useSharedFolders() ?? [];
  // below each photo: the folders it's in (in a folder: the other folders it's in too)
  const folderName = useMemo(() => new Map((folders?.folders ?? []).map((f) => [f.id, f.name])), [folders]);
  // where you are: null = everything (#photos); "none" = not in a folder; else a folder id. #folders shows folders only.
  const here = view === "folder" ? id : null;
  const folder = here && here !== "none" ? folders?.folders.find((f) => f.id === here) : undefined;
  const parentForNew = view === "folder" && here !== "none" ? here : null;
  const list: PhotoList | undefined = view === "favourites" || view === "archive" || view === "trash" ? view : undefined;
  const [year, setYear] = useState("");
  // search (on Photos): what you type, and what is searched for a moment after you stop typing
  const [typed, setTyped] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const x = setTimeout(() => setQ(typed.trim()), 300); return () => clearTimeout(x); }, [typed]);
  const [memories, setMemories] = useState<{ yearsAgo: number; photos: Photo[] }[]>([]);
  // a memory opened full screen: its photos
  const [memory, setMemory] = useState<Photo[] | null>(null);
  const [data, setData] = useState<{ total: number; photos: Photo[]; years: YearCount[] } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"move" | "add" | "share" | "link" | "new" | "rename" | "delete" | "folder-share" | "folder-link" | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number; failed: number; part: number } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const path = folder && folders ? pathOf(folders.folders, folder.id) : [];
  useCrumbs(view === "folder"
    // the app's home is Folders, so the trail starts there already
    ? [...(here === "none" ? [{ label: t("Not in a folder") }]
      : path.map((f, i) => ({ label: <span translate="no">{f.name}</span>, onClick: i < path.length - 1 ? () => go(folderPath(f.id)) : undefined })))]
    : undefined, [view, here, path.map((f) => f.name).join("/")]);

  const load = useCallback(() => view === "folders" ? Promise.resolve(setData({ total: 0, photos: [], years: [] }))
    : listPhotos({ folder: here ?? undefined, year: year || undefined, list, q: view === "photos" ? q || undefined : undefined }).then(setData, (e) => { notify(errorText(e), true); if (view === "folder") go("folders"); setData({ total: 0, photos: [], years: [] }); }), [view, here, year, list, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const loadMemories = useCallback(() => { if (view === "photos") listMemories().then((r) => setMemories(r.memories), () => setMemories([])); }, [view]);
  useEffect(() => { loadMemories(); window.addEventListener("photos-changed", loadMemories); return () => window.removeEventListener("photos-changed", loadMemories); }, [loadMemories]);
  useEffect(() => { window.addEventListener("photos-changed", load); return () => window.removeEventListener("photos-changed", load); }, [load]);

  const addFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])].filter((f) => IMAGE_TYPES.has(f.type) || VIDEO_TYPES.has(f.type));
    if (file.current) file.current.value = "";
    if (!list.length) { if (files?.length) notify(t("Only photos (JPEG, PNG, WebP) and videos (MP4, MOV, WebM) can be added."), true); return; }
    let failed = 0;
    setUpload({ done: 0, total: list.length, failed: 0, part: 0 });
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!;
      try {
        if (VIDEO_TYPES.has(f.type)) await uploadVideo(f, parentForNew, (x) => setUpload((u) => (u ? { ...u, part: x } : u)));
        else await uploadPhoto(f, parentForNew);
      } catch { failed++; }
      setUpload({ done: i + 1, total: list.length, failed, part: 0 });
    }
    setUpload(null);
    notify(failed ? t("{n} added, {f} could not be added", { n: list.length - failed, f: failed }) : t("{n} added", { n: list.length }), failed > 0);
    photosChanged();
  };

  useAddRequest(() => file.current?.click());
  const photos = data?.photos ?? [];
  const onToggle = (p: Photo, range: boolean) => {
    setSelected((s) => {
      const n = new Set(s);
      if (range && last) {
        const a = photos.findIndex((x) => x.id === last), b = photos.findIndex((x) => x.id === p.id);
        if (a >= 0 && b >= 0) { for (const x of photos.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(x.id); return n; }
      }
      if (n.has(p.id)) n.delete(p.id); else n.add(p.id);
      return n;
    });
    setLast(p.id);
  };
  const ids = [...selected];
  // something someone else added to your folder: you can only take it out of the folder
  const foreign = photos.some((p) => selected.has(p.id) && !p.mine);
  /** Run a change on the selection, say what happened, and clear it. */
  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); notify(done); setSelected(new Set()); photosChanged(); } catch (e) { notify(errorText(e), true); }
  };
  const del = () => act(() => api("POST", "/api/photos/delete", { ids }), plural(ids.length, "{n} moved to the trash", "{n} moved to the trash"));
  const forever = () => act(() => api("POST", "/api/photos/delete", { ids, forever: true }), t("{n} deleted", { n: ids.length }));
  const restore = () => act(() => api("POST", "/api/photos/restore", { ids }), plural(ids.length, "{n} restored", "{n} restored"));
  const emptyTrash = () => act(() => api("POST", "/api/photos/empty-trash", {}), t("Trash emptied"));
  // all selected already favourites: the button takes them off
  const allFavourite = photos.filter((p) => selected.has(p.id)).every((p) => p.favourite);
  const favourite = (on: boolean) => act(() => setFavourite(ids, on), on ? t("Added to favourites") : t("Removed from favourites"));
  const archive = (on: boolean) => act(() => setArchived(ids, on), on ? t("Archived") : t("Back on the timeline"));
  /** The heart in the full-screen view: changes it there at once, then on the server. */
  const favouriteOne = (p: Photo, on: boolean) => {
    const flip = (x: Photo) => (x.id === p.id ? { ...x, favourite: on } : x);
    setData((d) => (d ? { ...d, photos: d.photos.map(flip) } : d));
    setMemory((m) => (m ? m.map(flip) : m));
    setFavourite([p.id], on).then(() => { if (list === "favourites") photosChanged(); }, (e) => { notify(errorText(e), true); void load(); });
  };
  const takeOut = async () => {
    if (!folder) return;
    try { await setInFolder(ids, folder.id, false); notify(t("Taken out of this folder")); setSelected(new Set()); photosChanged(); }
    catch (e) { notify(errorText(e), true); }
  };
  /** The selected items (up to 4, in grid order) become the folder's cover; none: back to the latest ones. */
  const cover = async (chosen: string[]) => {
    if (!folder) return;
    try { await setCover(folder.id, chosen); notify(chosen.length ? t("Folder cover set") : t("The cover shows the latest photos again")); setSelected(new Set()); photosChanged(); }
    catch (e) { notify(errorText(e), true); }
  };
  const folderLabel = (p: Photo) => {
    // added to your folder by someone you shared it with: who added it
    if (!p.mine) return <span className="flex min-w-0 items-center gap-1" title={t("Added by {x}", { x: p.owner })}><Users className="size-3 shrink-0" /><span className="truncate" translate="no">{p.owner}</span></span>;
    const names = p.folderIds.filter((f) => f !== folder?.id).map((f) => folderName.get(f)).filter((n): n is string => !!n).sort((a, b) => a.localeCompare(b));
    return names.length ? <span className="flex min-w-0 items-center gap-1" title={names.join(", ")}><Folder className="size-3 shrink-0" /><span className="truncate" translate="no">{names.join(", ")}</span></span> : null;
  };
  const deleteFolder = async () => {
    if (!folder) return;
    try { await api("DELETE", `/api/folders/${encodeURIComponent(folder.id)}`); notify(t("Folder deleted; what was in it moved up a level")); photosChanged(); go(folder.parentId ? folderPath(folder.parentId) : "folders"); }
    catch (e) { notify(errorText(e), true); }
  };

  const subfolders = view === "folders" ? folders?.folders.filter((f) => !f.parentId) ?? [] : folder ? folders?.folders.filter((f) => f.parentId === folder.id) ?? [] : [];
  const title = view === "folders" ? t("Folders") : view === "photos" ? t("Photos") : view === "favourites" ? t("Favourites") : view === "archive" ? t("Archive") : view === "trash" ? t("Trash") : here === "none" ? t("Not in a folder") : folder ? <span translate="no">{folder.name}</span> : "…";
  const videos = photos.filter((p) => p.kind === "video").length;

  return <>
    <PageHeader title={title}
      description={view === "folders" ? (folders ? plural(subfolders.length, "{n} folder", "{n} folders") : undefined)
        // a folder with subfolders: how many, and everything inside it (each item once), like on its card
        : folder && subfolders.length ? `${plural(subfolders.length, "{n} folder", "{n} folders")} · ${plural(folder.total ?? folder.count, "{n} item", "{n} items")}`
        : data ? countText(data.total, videos) : undefined}
      action={<div className="flex flex-wrap gap-2">
        {photos.length > 0 && <Button variant="outline" onClick={() => setSelected(selected.size === photos.length ? new Set() : new Set(photos.map((p) => p.id)))}>{selected.size === photos.length ? t("Select none") : t("Select all")}</Button>}
        {(view === "folders" || folder) && <Button variant="outline" onClick={() => setDialog("new")}><FolderPlus />{t("New folder")}</Button>}
        {folder && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={t("Folder")}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDialog("folder-share")}><Users />{t("Share folder…")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("folder-link")}><Link2 />{t("Link to this folder…")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("rename")}><Pencil />{t("Rename folder")}</DropdownMenuItem>
            {folder.coverChosen && <DropdownMenuItem onSelect={() => void cover([])}><ImageIcon />{t("Cover: latest photos")}</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setDialog("delete")} className="text-destructive"><Trash2 />{t("Delete folder")}</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>}
        {view === "trash" && photos.length > 0 && <ConfirmButton confirmText={t("Delete everything in the trash for good?")} onConfirm={emptyTrash}><Trash2 />{t("Empty trash")}</ConfirmButton>}
        {view !== "folders" && !list && <Button disabled={!!upload} onClick={() => file.current?.click()}>{upload ? <Loader2 className="animate-spin" /> : <ImagePlus />}{t("Upload")}</Button>}
      </div>} />
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />

    {upload && <div className="mb-4 flex flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="text-sm">{t("Uploading {n} of {m}…", { n: Math.min(upload.done + 1, upload.total), m: upload.total })}</div>
      <Progress value={((upload.done + upload.part) / upload.total) * 100} /></div>}

    {view === "trash" && <p className="-mt-2 mb-4 text-sm text-muted-foreground">{t("Only you see what's in the trash. It is deleted for good after 30 days.")}</p>}
    {view === "archive" && <p className="-mt-2 mb-4 text-sm text-muted-foreground">{t("Archived photos and videos are off the timeline, but stay in their folders and shares.")}</p>}
    {view === "photos" && <div className="relative mb-4 max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={100} placeholder={t("Search by name, caption or folder")} aria-label={t("Search")} className="pl-9" />
    </div>}
    {view === "photos" && !q && !year && memories.length > 0 && <div className="mb-6 flex gap-3 overflow-x-auto pb-1">
      {memories.map((m) => <button key={m.yearsAgo} type="button" onClick={() => setMemory(m.photos)}
        className="relative aspect-[3/4] w-32 shrink-0 overflow-hidden rounded-xl bg-muted text-left sm:w-40">
        <img src={fileUrl(m.photos[0]!.id, m.photos[0]!.hasThumb ? "thumb" : "full", m.photos[0]!.rev)} alt="" loading="lazy" className="size-full object-cover" />
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pt-8 pb-2 text-sm font-medium text-white">
          {plural(m.yearsAgo, "{n} year ago", "{n} years ago")}</span>
      </button>)}
    </div>}

    {subfolders.length > 0 && <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {subfolders.map((f) => <FolderCard key={f.id} f={f} onOpen={() => go(folderPath(f.id))} />)}
      {view === "folders" && (folders?.notInFolder ?? 0) > 0 && <FolderCard f={{ name: t("Not in a folder"), count: folders!.notInFolder, subfolders: 0, covers: [] }} onOpen={() => go(folderPath(null))} />}
    </div>}
    {view === "folders" && shared.length > 0 && <section className="mb-6 flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{t("Shared with me")}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {shared.map((f) => <FolderCard key={f.id} f={{ ...f, subfolders: 0 }} badge={<SharedMark owner={f.owner} />} onOpen={() => go(`shared/${f.id}`)} />)}</div>
    </section>}
    {view === "folders" && folders && !subfolders.length && !shared.length && <EmptyState icon={FolderPlus} title={t("No folders yet")}
      action={<Button onClick={() => setDialog("new")}><FolderPlus />{t("New folder")}</Button>}>
      {t("Make folders and subfolders, then upload into them or move photos and videos there.")}</EmptyState>}

    {view !== "folders" && (data?.years.length ?? 0) > 1 && <div className="mb-4 flex flex-wrap items-center gap-1.5">
      {(data?.years ?? []).map((y) => <Chip key={y.year} label={y.year} count={y.count} active={year === y.year} onClick={() => setYear(year === y.year ? "" : y.year)} />)}
    </div>}

    {view === "folders" ? null : !data ? <Loading /> : !photos.length ? (subfolders.length ? null : <EmptyState icon={Images}
      title={q ? t("Nothing found") : view === "favourites" ? t("No favourites yet") : view === "archive" ? t("Nothing archived") : view === "trash" ? t("The trash is empty") : folder ? t("This folder is empty") : t("No photos or videos yet")}
      action={list || q ? undefined : <Button onClick={() => file.current?.click()}><ImagePlus />{t("Upload photos and videos")}</Button>}>
      {q ? t("Try another word.") : view === "favourites" ? t("Tap the heart on a photo to find it here.") : list ? null : folder ? t("Upload into it, or select photos elsewhere and move them here.") : t("Add photos and videos from this device. The originals are kept as they are.")}</EmptyState>)
      : <PhotoGrid photos={photos} src={(p) => fileUrl(p.id, p.hasThumb ? "thumb" : "full", p.rev)} selected={selected} onToggle={onToggle} onOpen={setOpen}
          label={here === "none" ? undefined : folderLabel} />}

    {selected.size > 0 && <div className="sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] z-20 lg:bottom-3 mt-4 flex justify-center">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-popover p-1.5 shadow-lg">
        <span className="px-2 text-sm font-medium tabular-nums whitespace-nowrap">{plural(selected.size, "{n} selected", "{n} selected")}</span>
        {view === "trash" ? <>
          <Button size="sm" variant="ghost" onClick={() => void restore()}><RotateCcw />{t("Restore")}</Button>
          <ConfirmButton confirmText={plural(selected.size, "Delete {n} item for good?", "Delete {n} items for good?")} onConfirm={forever}><Trash2 />{t("Delete for good")}</ConfirmButton>
        </> : <>
        <Button size="sm" variant="ghost" onClick={() => void favourite(!allFavourite)}><Heart className={cn(allFavourite && "fill-current")} />{allFavourite ? t("Unfavourite") : t("Favourite")}</Button>
        {!foreign && <><Button size="sm" variant="ghost" onClick={() => setDialog("add")}><FolderPlus />{t("Add to folder")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog("move")}><FolderInput />{t("Move")}</Button></>}
        {folder && <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label={t("More")}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuItem onSelect={() => void takeOut()}><FolderMinus />{t("Take out of folder")}</DropdownMenuItem>
            {!foreign && <DropdownMenuItem disabled={selected.size > 4} onSelect={() => void cover(photos.filter((p) => selected.has(p.id)).map((p) => p.id))}>
              <ImageIcon />{selected.size > 4 ? t("Choose up to 4 for the cover") : t("Use as cover")}</DropdownMenuItem>}
          </DropdownMenuContent></DropdownMenu>}
        {!foreign && <><Button size="sm" variant="ghost" onClick={() => setDialog("share")}><Users />{t("Share")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog("link")}><Link2 />{t("Link")}</Button>
        {view === "archive" ? <Button size="sm" variant="ghost" onClick={() => void archive(false)}><ArchiveRestore />{t("Unarchive")}</Button>
          : <Button size="sm" variant="ghost" onClick={() => void archive(true)}><Archive />{t("Archive")}</Button>}
        <ConfirmButton confirmText={plural(selected.size, "Move {n} item to the trash?", "Move {n} items to the trash?")} onConfirm={del}><Trash2 />{t("Delete")}</ConfirmButton></>}
        </>}
        <Button size="icon" variant="ghost" className="size-8" aria-label={t("Clear selection")} onClick={() => setSelected(new Set())}><X /></Button>
      </div>
    </div>}

    {dialog === "move" && <MoveDialog ids={ids} current={folder?.id ?? null} onClose={() => setDialog(null)} onDone={() => setSelected(new Set())} />}
    {dialog === "add" && <MoveDialog mode="add" ids={ids} current={null} onClose={() => setDialog(null)} onDone={() => setSelected(new Set())} />}
    {dialog === "share" && <ShareDialog ids={ids} onClose={() => setDialog(null)} />}
    {dialog === "link" && <LinkDialog ids={ids} onClose={() => setDialog(null)} />}
    {dialog === "folder-share" && folder && <FolderShareDialog folder={folder} onClose={() => setDialog(null)} />}
    {dialog === "folder-link" && folder && <LinkDialog folder={folder} onClose={() => setDialog(null)} />}
    {dialog === "new" && <FolderNameDialog parentId={parentForNew} onClose={() => setDialog(null)} onDone={(fid) => go(folderPath(fid))} />}
    {dialog === "delete" && folder && <FormPanel title={t("Delete this folder?")} description={t("What's in it moves up a level; no photo or video is deleted.")} onClose={() => setDialog(null)}
      footer={<><Button variant="ghost" onClick={() => setDialog(null)}>{t("Cancel")}</Button><Button variant="destructive" onClick={() => { setDialog(null); void deleteFolder(); }}><Trash2 />{t("Delete folder")}</Button></>}>{null}</FormPanel>}
    {dialog === "rename" && folder && <FolderNameDialog folder={folder} onClose={() => setDialog(null)} onDone={() => undefined} />}
    {open !== null && <Viewer photos={photos} start={open} src={(p) => fileUrl(p.id, "full", p.rev)} downloadHref={(p) => `${fileUrl(p.id, "full", p.rev)}&download=1`} onClose={() => setOpen(null)} canEdit={(p) => p.mine && !p.trashedAt}
      onFavourite={view === "trash" ? undefined : favouriteOne}>
      {(p, mode, setMode) => <PhotoDetails key={p.id} photo={p} startEditing={mode === "edit"} onEdit={() => setMode("edit")} onDone={() => setMode("info")} onChanged={load} onDeleted={() => { setOpen(null); photosChanged(); }} />}
    </Viewer>}
    {memory && <Viewer photos={memory} start={0} src={(p) => fileUrl(p.id, "full", p.rev)} downloadHref={(p) => `${fileUrl(p.id, "full", p.rev)}&download=1`} onClose={() => setMemory(null)} onFavourite={favouriteOne} />}
  </>;
}
