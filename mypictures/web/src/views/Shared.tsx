/** Photos others shared with you, and the links you made (with how often they were opened, and stop / remove). */
import { ArrowLeft, Ban, Folder as FolderIcon, ImagePlus, Images, Link2, Loader2, Lock, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { ConfirmButton, EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { FolderCard, SharedMark, type SharedFolder } from "@/components/folder-bits";
import { Button } from "@/components/ui/button";
import { PhotoGrid, Viewer } from "@/components/photo-bits";
import { PhotoDetails } from "@/components/photo-details";
import { api, errorText } from "@/lib/api";
import { dateText, plural, t } from "@/lib/i18n";
import { IMAGE_TYPES, VIDEO_TYPES, fileUrl, listPhotos, setFavourite, uploadPhoto, uploadVideo, type Link, type Photo } from "@/lib/photos";

import { notify } from "@/lib/toast";
import { useNav } from "@/lib/router";

const day = (ms: number) => dateText(new Date(ms).toISOString().slice(0, 10));

export default function Shared({ id }: { id: string }) {
  const [tab, setTab] = useState<"with-me" | "links">(() => (location.hash.includes("links") ? "links" : "with-me"));
  return <>
    <PageHeader title={t("Shared")} action={<div className="segmented" role="group" aria-label={t("Shared")}>
      <button type="button" aria-pressed={tab === "with-me"} onClick={() => setTab("with-me")}>{t("Shared with me")}</button>
      <button type="button" aria-pressed={tab === "links"} onClick={() => setTab("links")}>{t("My links")}</button>
    </div>} />
    {tab === "with-me" || id ? <WithMe folderId={id} /> : <Links />}
  </>;
}

/** What's shared with you; `folderId` (#shared/<id>) opens one shared folder. */
function WithMe({ folderId }: { folderId: string }) {
  const { go } = useNav();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [folders, setFolders] = useState<SharedFolder[]>([]);
  const inFolder = folderId ? folders.find((f) => f.id === folderId) ?? null : null;
  const setInFolder = (f: SharedFolder | null) => go(f ? `shared/${f.id}` : "shared");
  const [open, setOpen] = useState<number | null>(null);
  const load = () => {
    setOpen(null);
    void api<{ folders: SharedFolder[] }>("GET", "/api/shared-folders").then((r) => setFolders(r.folders), () => setFolders([]));
    return listPhotos({ scope: "shared", folder: folderId || undefined }).then((r) => setPhotos(r.photos), (e) => { notify(errorText(e), true); setPhotos([]); });
  };
  useEffect(() => { setPhotos(null); void load(); }, [folderId]);
  // a folder shared with "Can add": upload into it (what you add stays yours)
  const file = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<{ done: number; total: number; part: number } | null>(null);
  const addFiles = async (files: FileList | null) => {
    if (!inFolder) return;
    const list = [...(files ?? [])].filter((f) => IMAGE_TYPES.has(f.type) || VIDEO_TYPES.has(f.type));
    if (file.current) file.current.value = "";
    if (!list.length) { if (files?.length) notify(t("Only photos (JPEG, PNG, WebP) and videos (MP4, MOV, WebM) can be added."), true); return; }
    let failed = 0;
    setUpload({ done: 0, total: list.length, part: 0 });
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!;
      try {
        if (VIDEO_TYPES.has(f.type)) await uploadVideo(f, inFolder.id, (x) => setUpload((u) => (u ? { ...u, part: x } : u)));
        else await uploadPhoto(f, inFolder.id);
      } catch { failed++; }
      setUpload({ done: i + 1, total: list.length, part: 0 });
    }
    setUpload(null);
    notify(failed ? t("{n} added, {f} could not be added", { n: list.length - failed, f: failed }) : t("{n} added", { n: list.length }), failed > 0);
    void load();
  };
  if (!photos) return <Loading />;
  if (!photos.length && !folders.length && !inFolder) return <EmptyState icon={Images} title={t("Nothing shared with you yet")}>{t("When someone on this app shares photos or folders with you, they show here.")}</EmptyState>;
  return <div className="flex flex-col gap-5">
    {inFolder ? <div className="flex min-w-0 items-center gap-2">
      <Button variant="ghost" size="sm" className="shrink-0" aria-label={t("Shared with me")} onClick={() => setInFolder(null)}><ArrowLeft /><span className="hidden sm:inline">{t("Shared with me")}</span></Button>
      <FolderIcon className="size-4 shrink-0 text-muted-foreground" /><span className="truncate font-medium" translate="no">{inFolder.name}</span>
      <span className="shrink-0 text-sm text-muted-foreground">· <span translate="no">{inFolder.owner}</span></span>
      {inFolder.canAdd && <Button className="ml-auto shrink-0" disabled={!!upload} onClick={() => file.current?.click()}>{upload ? <Loader2 className="animate-spin" /> : <ImagePlus />}{t("Upload")}</Button>}
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />
    </div> : folders.length > 0 && <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{t("Folders")}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {folders.map((f) => <FolderCard key={f.id} f={{ ...f, subfolders: 0 }} badge={<SharedMark owner={f.owner} />} onOpen={() => setInFolder(f)} />)}</div>
    </section>}
    {upload && <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="text-sm">{t("Uploading {n} of {m}…", { n: Math.min(upload.done + 1, upload.total), m: upload.total })}</div>
      <Progress value={((upload.done + upload.part) / upload.total) * 100} /></div>}
    {!inFolder && folders.length > 0 && photos.length > 0 && <h2 className="-mb-3 text-sm font-medium text-muted-foreground">{t("All shared photos")}</h2>}
    {photos.length ? <PhotoGrid photos={photos} src={(p) => fileUrl(p.id, p.hasThumb ? "thumb" : "full", p.rev)} onOpen={setOpen}
      label={(p) => <span className="truncate" translate="no" title={p.owner}>{p.owner}</span>} />
      : <EmptyState icon={Images} title={t("This folder is empty")}>{inFolder?.canAdd ? t("Upload photos and videos into it, or wait for others to add some.") : t("Photos added to it later show here.")}</EmptyState>}
    {open !== null && <Viewer photos={photos} start={open} src={(p) => fileUrl(p.id, "full", p.rev)} downloadHref={(p) => `${fileUrl(p.id, "full", p.rev)}&download=1`} onClose={() => setOpen(null)} canEdit={(p) => p.mine}
      onFavourite={(p, on) => { setPhotos((l) => l?.map((x) => (x.id === p.id ? { ...x, favourite: on } : x)) ?? l); setFavourite([p.id], on).catch((e) => notify(errorText(e), true)); }}>
      {(p, mode, setMode) => <PhotoDetails key={p.id} photo={p} startEditing={mode === "edit"} onEdit={() => setMode("edit")} onDone={() => setMode("info")} onChanged={() => void load()} onDeleted={() => setOpen(null)} />}
    </Viewer>}
  </div>;
}

function Links() {
  const [links, setLinks] = useState<Link[] | null>(null);
  const load = () => api<{ links: Link[] }>("GET", "/api/links").then((r) => setLinks(r.links), (e) => { notify(errorText(e), true); setLinks([]); });
  useEffect(() => { void load(); }, []);
  if (!links) return <Loading />;
  if (!links.length) return <EmptyState icon={Link2} title={t("No links yet")}>{t("Select photos and choose Link to let anyone with the link see them.")}</EmptyState>;
  const stop = async (l: Link) => { try { await api("DELETE", `/api/links/${encodeURIComponent(l.id)}`); notify(l.revoked ? t("Link removed") : t("Link stopped")); await load(); } catch (e) { notify(errorText(e), true); } };
  return <div className="flex flex-col divide-y rounded-lg border bg-card">
    {links.map((l) => {
      const state = l.revoked ? t("Stopped") : l.expired ? t("Expired") : l.expiresAt ? t("Until {x}", { x: day(l.expiresAt) }) : t("No expiry");
      return <div key={l.id} className="flex flex-wrap items-center gap-3 p-3">
        <div className="flex shrink-0 -space-x-3">{l.photos.slice(0, 3).map((p) => <img key={p} src={fileUrl(p)} alt="" className="size-12 rounded-md border-2 border-card object-cover" loading="lazy" />)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate font-medium">{l.password && <Lock className="size-3.5 shrink-0 text-muted-foreground" />}<span className="truncate" translate="no">{l.title || l.folder || t("Untitled link")}</span></div>
          <div className="text-xs text-muted-foreground">{[l.folder ? t("Folder: {x}", { x: l.folder }) : "", plural(l.count, "{n} photo", "{n} photos"), t("made {x}", { x: day(l.createdAt) }), state, plural(l.views, "opened {n} time", "opened {n} times"), l.allowDownload ? t("downloads on") : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <ConfirmButton confirmText={l.revoked ? t("Remove from the list?") : t("Stop this link?")} onConfirm={() => stop(l)}>
          {l.revoked ? <><Trash2 />{t("Remove")}</> : <><Ban />{t("Stop")}</>}</ConfirmButton>
      </div>;
    })}
  </div>;
}
