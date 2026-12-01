/** The side of the viewer: date, caption, tags, who it is shared with; editable when the photo is yours. */
import { CalendarDays, Trash2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton } from "@/components/kit/blocks";
import { photoDate, TagChip } from "@/components/photo-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { splitTags, when, type Photo } from "@/lib/photos";
import { tagPath, useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export function PhotoDetails({ photo, onChanged, onDeleted }: { photo: Photo; onChanged: () => void; onDeleted: () => void }) {
  const { go } = useNav();
  const [caption, setCaption] = useState(photo.caption);
  const [tags, setTags] = useState(photo.tags);
  const [add, setAdd] = useState("");
  const [sharedWith, setSharedWith] = useState<{ id: string; username: string }[]>([]);
  useEffect(() => { if (photo.mine) api<{ sharedWith: { id: string; username: string }[] }>("GET", `/api/photos/${encodeURIComponent(photo.id)}`).then((r) => setSharedWith(r.sharedWith), () => {}); }, [photo.id, photo.mine]);

  const tagOp = async (body: { add?: string[]; remove?: string[] }) => {
    try {
      await api("POST", "/api/photos/tags", { ids: [photo.id], ...body });
      setTags((x) => [...new Set([...x.filter((y) => !body.remove?.some((r) => r.toLowerCase() === y.toLowerCase())), ...(body.add ?? [])])].sort());
      onChanged();
    } catch (e) { notify(errorText(e), true); }
  };
  const saveCaption = async () => {
    if (caption.trim() === photo.caption) return;
    try { await api("PATCH", `/api/photos/${encodeURIComponent(photo.id)}`, { caption: caption.trim() }); notify(t("Saved")); onChanged(); } catch (e) { notify(errorText(e), true); }
  };
  const unshare = async (userId: string) => {
    try { await api("POST", "/api/photos/share", { ids: [photo.id], people: [userId], share: false }); setSharedWith((s) => s.filter((x) => x.id !== userId)); onChanged(); } catch (e) { notify(errorText(e), true); }
  };

  return <>
    <div className="flex items-start gap-2 text-sm"><CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div><div className="font-medium">{photoDate(when(photo))}</div>
        <div className="text-xs text-muted-foreground">{[photo.width && photo.height ? `${photo.width} × ${photo.height}` : "", photo.mine ? "" : t("From {x}", { x: photo.owner })].filter(Boolean).join(" · ")}</div>
        {photo.name && <div className="truncate text-xs text-muted-foreground" translate="no">{photo.name}</div>}</div></div>

    {photo.mine ? <Textarea rows={2} value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={() => void saveCaption()} maxLength={500} placeholder={t("Add a caption")} />
      : photo.caption && <p className="text-sm whitespace-pre-wrap" translate="no">{photo.caption}</p>}

    <div className="flex flex-col gap-2">
      <div className="text-sm font-medium">{t("Tags")}</div>
      <div className="flex flex-wrap gap-1.5">{tags.map((tg) => <TagChip key={tg} tag={tg} onClick={() => go(tagPath(tg))}
        onRemove={photo.mine && tg !== photo.year ? () => void tagOp({ remove: [tg] }) : undefined} />)}</div>
      {photo.mine && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const a = splitTags(add); if (a.length) { void tagOp({ add: a }); setAdd(""); } }}>
        <Input value={add} onChange={(e) => setAdd(e.target.value)} placeholder={t("Add a tag")} maxLength={200} className="h-8" />
        <Button type="submit" size="sm" variant="secondary" disabled={!add.trim()}>{t("Add")}</Button></form>}
    </div>

    {photo.mine && sharedWith.length > 0 && <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-sm font-medium"><Users className="size-4" />{t("Shared with")}</div>
      {sharedWith.map((u) => <div key={u.id} className="flex items-center justify-between gap-2 text-sm"><span translate="no">{u.username}</span>
        <Button size="sm" variant="ghost" onClick={() => void unshare(u.id)}>{t("Stop sharing")}</Button></div>)}
    </div>}

    {photo.mine && <div className="mt-auto border-t pt-3">
      <ConfirmButton confirmText={photo.kind === "video" ? t("Delete this video?") : t("Delete this photo?")} onConfirm={async () => {
        try { await api("POST", "/api/photos/delete", { ids: [photo.id] }); notify(photo.kind === "video" ? t("Video deleted") : t("Photo deleted")); onDeleted(); } catch (e) { notify(errorText(e), true); }
      }}><Trash2 />{photo.kind === "video" ? t("Delete video") : t("Delete photo")}</ConfirmButton></div>}
  </>;
}
