/** Your photos and videos by month: upload, filter by tags, select many to tag, share, link or delete, and open one full size. */
import { ImagePlus, Images, Link2, Loader2, Tag, Trash2, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmButton, EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { LinkDialog, ShareDialog, TagDialog } from "@/components/photo-actions";
import { PhotoGrid, TagChip, Viewer } from "@/components/photo-bits";
import { PhotoDetails } from "@/components/photo-details";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { plural, t } from "@/lib/i18n";
import { IMAGE_TYPES, VIDEO_TYPES, fileUrl, listPhotos, photosChanged, uploadPhoto, uploadVideo, type Photo, type TagCount } from "@/lib/photos";
import { tagPath, useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

/** "15 photos", or "14 photos · 1 video" when some are videos. */
const countText = (total: number, videos: number) => (videos ? `${plural(total - videos, "{n} photo", "{n} photos")} · ${plural(videos, "{n} video", "{n} videos")}` : plural(total, "{n} photo", "{n} photos"));

export default function Photos({ id }: { id: string }) {
  const { go, view } = useNav();
  const [extra, setExtra] = useState<string[]>([]);
  const tags = view === "tag" && id ? [id, ...extra] : extra;
  const [data, setData] = useState<{ total: number; photos: Photo[]; tags: TagCount[] } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"tag" | "share" | "link" | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number; failed: number; part: number } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useCrumbs(view === "tag" ? [{ label: <span translate="no">{id}</span> }] : undefined, [view, id]);

  const key = tags.join(",");
  const load = useCallback(() => listPhotos({ tags }).then(setData, (e) => { notify(errorText(e), true); setData({ total: 0, photos: [], tags: [] }); }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { window.addEventListener("photos-changed", load); return () => window.removeEventListener("photos-changed", load); }, [load]);

  const addFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])].filter((f) => IMAGE_TYPES.has(f.type) || VIDEO_TYPES.has(f.type));
    if (file.current) file.current.value = "";
    if (!list.length) { if (files?.length) notify(t("Only photos (JPEG, PNG, WebP) and videos (MP4, MOV, WebM) can be added."), true); return; }
    let failed = 0;
    setUpload({ done: 0, total: list.length, failed: 0, part: 0 });
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!, tags = view === "tag" && id && !/^\d{4}$/.test(id) ? [id] : [];
      try {
        if (VIDEO_TYPES.has(f.type)) await uploadVideo(f, tags, (x) => setUpload((u) => (u ? { ...u, part: x } : u)));
        else await uploadPhoto(f, tags);
      }
      catch { failed++; }
      setUpload({ done: i + 1, total: list.length, failed, part: 0 });
    }
    setUpload(null);
    notify(failed ? t("{n} added, {f} could not be added", { n: list.length - failed, f: failed }) : t("{n} added", { n: list.length }), failed > 0);
    photosChanged();
  };

  const photos = data?.photos ?? [];
  const toggle = (p: Photo, range: boolean) => setSelected((s) => {
    const n = new Set(s);
    if (range && last) {
      const a = photos.findIndex((x) => x.id === last), b = photos.findIndex((x) => x.id === p.id);
      if (a >= 0 && b >= 0) { for (const x of photos.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(x.id); return n; }
    }
    if (n.has(p.id)) n.delete(p.id); else n.add(p.id);
    return n;
  });
  const onToggle = (p: Photo, range: boolean) => { toggle(p, range); setLast(p.id); };
  const ids = [...selected];
  const del = async () => {
    try { await api("POST", "/api/photos/delete", { ids }); notify(t("{n} deleted", { n: ids.length })); setSelected(new Set()); photosChanged(); }
    catch (e) { notify(errorText(e), true); }
  };

  return <>
    <PageHeader title={view === "tag" ? <span translate="no">{id}</span> : t("Photos")}
      description={data ? countText(data.total, data.photos.filter((p) => p.kind === "video").length) : undefined}
      action={<div className="flex gap-2">
        {photos.length > 0 && <Button variant="outline" onClick={() => setSelected(selected.size === photos.length ? new Set() : new Set(photos.map((p) => p.id)))}>{selected.size === photos.length ? t("Select none") : t("Select all")}</Button>}
        <Button disabled={!!upload} onClick={() => file.current?.click()}>{upload ? <Loader2 className="animate-spin" /> : <ImagePlus />}{t("Upload")}</Button>
      </div>} />
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />

    {upload && <div className="mb-4 flex flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="text-sm">{t("Uploading {n} of {m}…", { n: Math.min(upload.done + 1, upload.total), m: upload.total })}</div>
      <Progress value={((upload.done + upload.part) / upload.total) * 100} /></div>}

    {(tags.length > 0 || (data?.tags.length ?? 0) > 0) && <div className="mb-4 flex flex-wrap items-center gap-1.5">
      {tags.map((tg, n) => <TagChip key={tg} tag={tg} active onRemove={() => (n === 0 && view === "tag" ? go(extra.length ? tagPath(extra[0]!) : "photos") : setExtra(extra.filter((x) => x !== tg)))} />)}
      {(data?.tags ?? []).slice(0, tags.length ? 12 : 20).map((x) => <TagChip key={x.tag} tag={x.tag} count={x.count}
        onClick={() => (tags.length ? setExtra([...extra, x.tag]) : go(tagPath(x.tag)))} />)}
    </div>}

    {!data ? <Loading /> : !photos.length ? <EmptyState icon={Images} title={tags.length ? t("Nothing with these tags") : t("No photos or videos yet")}
      action={!tags.length && <Button onClick={() => file.current?.click()}><ImagePlus />{t("Upload photos and videos")}</Button>}>
      {!tags.length && t("Add photos and videos from this device. The originals are kept as they are, and each gets its year as a tag.")}</EmptyState>
      : <PhotoGrid photos={photos} src={(p) => fileUrl(p.id, p.hasThumb ? "thumb" : "full")} selected={selected} onToggle={onToggle} onOpen={setOpen}
        badge={(p) => p.mine ? null : <span className="rounded-full bg-black/55 px-1.5 py-0.5 text-[11px] text-white" translate="no">{p.owner}</span>} />}

    {selected.size > 0 && <div className="sticky bottom-3 z-20 mt-4 flex justify-center">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-popover p-1.5 shadow-lg">
        <span className="px-2 text-sm font-medium tabular-nums whitespace-nowrap">{plural(selected.size, "{n} selected", "{n} selected")}</span>
        <Button size="sm" variant="ghost" onClick={() => setDialog("tag")}><Tag />{t("Tag")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog("share")}><Users />{t("Share")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog("link")}><Link2 />{t("Link")}</Button>
        <ConfirmButton confirmText={plural(selected.size, "Delete {n} item?", "Delete {n} items?")} onConfirm={del}><Trash2 />{t("Delete")}</ConfirmButton>
        <Button size="icon" variant="ghost" className="size-8" aria-label={t("Clear selection")} onClick={() => setSelected(new Set())}><X /></Button>
      </div>
    </div>}

    {dialog === "tag" && <TagDialog ids={ids} onClose={() => setDialog(null)} onDone={() => setSelected(new Set())} />}
    {dialog === "share" && <ShareDialog ids={ids} onClose={() => setDialog(null)} />}
    {dialog === "link" && <LinkDialog ids={ids} onClose={() => setDialog(null)} />}
    {open !== null && <Viewer photos={photos} start={open} src={(p) => fileUrl(p.id, "full")} downloadHref={(p) => `${fileUrl(p.id, "full")}?download=1`} onClose={() => setOpen(null)}>
      {(p) => <PhotoDetails key={p.id} photo={p} onChanged={load} onDeleted={() => { setOpen(null); photosChanged(); }} />}
    </Viewer>}
  </>;
}
