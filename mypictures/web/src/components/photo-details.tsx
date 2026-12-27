/** The side of the viewer: date, caption, folders, who it is shared with. Read first; when the photo is yours,
 *  Edit shows the fields and buttons that change it. */
import { CalendarDays, Check, ChevronDown, Crop, Folder as FolderIcon, FolderInput, FolderPlus, Info, Pencil, RotateCcw, Trash2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton } from "@/components/kit/blocks";
import { photoDate } from "@/components/photo-bits";
import { useFolders } from "@/components/folder-bits";
import { MoveDialog } from "@/components/photo-actions";
import { PhotoEditor } from "@/components/photo-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { pathOf, setInFolder, when, type Photo } from "@/lib/photos";
import { folderPath, useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const clockAt = (ms: number) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const sizeText = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

interface Details { size: number; mime: string; name: string; width: number | null; height: number | null; duration: number | null; takenAt: number | null; uploadedAt: number;
  exif: { make: string | null; model: string | null; lens: string | null; software: string | null; taken: string | null; exposure: string | null; fNumber: number | null;
    iso: number | null; focalLength: number | null; focal35: number | null; flash: boolean | null; gps: { lat: number; lon: number; alt: number | null } | null } | null }

/** File and camera details, opened on request (read from the original on the Umbrel). */
function FileDetails({ photo }: { photo: Photo }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Details | null>(null);
  useEffect(() => { if (open && !d) api<Details>("GET", `/api/photos/${encodeURIComponent(photo.id)}/details`).then(setD, () => {}); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: [string, React.ReactNode][] = [];
  if (d) {
    const e = d.exif;
    const camera = e ? [e.make, e.model && e.make && e.model.startsWith(e.make) ? e.model.slice(e.make.length).trim() : e.model].filter(Boolean).join(" ") : "";
    if (camera) rows.push([t("Camera"), camera]);
    if (e?.lens) rows.push([t("Lens"), e.lens]);
    const shot = e ? [e.focalLength ? `${e.focalLength} mm${e.focal35 && e.focal35 !== e.focalLength ? ` (${e.focal35} mm)` : ""}` : "", e.fNumber ? `ƒ/${e.fNumber}` : "", e.exposure ?? "", e.iso ? `ISO ${e.iso}` : ""].filter(Boolean).join(" · ") : "";
    if (shot) rows.push([t("Exposure"), shot]);
    if (e?.flash !== null && e?.flash !== undefined) rows.push([t("Flash"), e.flash ? t("Fired") : t("Off")]);
    if (e?.gps) rows.push([t("Place"), <a key="gps" className="underline underline-offset-2" href={`https://www.openstreetmap.org/?mlat=${e.gps.lat}&mlon=${e.gps.lon}#map=15/${e.gps.lat}/${e.gps.lon}`} target="_blank" rel="noopener noreferrer">
      {e.gps.lat.toFixed(5)}, {e.gps.lon.toFixed(5)}{e.gps.alt !== null ? ` · ${e.gps.alt} m` : ""}</a>]);
    if (e?.software) rows.push([t("Software"), e.software]);
    rows.push([t("File"), [d.mime.split("/")[1]?.toUpperCase(), sizeText(d.size), d.width && d.height ? `${d.width} × ${d.height}` : "", d.width && d.height && photo.kind !== "video" ? `${((d.width * d.height) / 1e6).toFixed(1)} MP` : ""].filter(Boolean).join(" · ")]);
    rows.push([t("Uploaded"), `${photoDate(d.uploadedAt)}`]);
  }
  return <div className="flex flex-col gap-2">
    <button type="button" className="flex items-center gap-1.5 text-left text-sm font-medium" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Info className="size-4" />{t("Details")}<ChevronDown className={`ml-auto size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} /></button>
    {open && (d ? <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words" translate="no">{v}</dd></div>)}
      {!d.exif && photo.kind !== "video" && <p className="col-span-2 text-xs text-muted-foreground">{t("No camera details in this file.")}</p>}</dl>
      : <p className="text-xs text-muted-foreground">{t("Loading…")}</p>)}
  </div>;
}

/** In the viewer, `onEdit` / `onDone` switch its panel between Info and Edit instead of changing in place. */
export function PhotoDetails({ photo, onChanged, onDeleted, startEditing = false, onEdit, onDone }: { photo: Photo; onChanged: () => void; onDeleted: () => void; startEditing?: boolean; onEdit?: () => void; onDone?: () => void }) {
  const { go } = useNav();
  const [caption, setCaption] = useState(photo.caption);
  const [moving, setMoving] = useState<"move" | "add" | null>(null);
  const [editing, setEditing] = useState(false);
  // Edit pressed: the fields and buttons that change the photo show (each photo opens read-only again)
  const [changing, setChanging] = useState(startEditing);
  const folders = useFolders();
  // every folder it's in, as "Trips / Porto", in name order
  const paths = folders ? photo.folderIds.map((id) => ({ id, path: pathOf(folders.folders, id) })).filter((x) => x.path.length)
    .map((x) => ({ id: x.id, text: x.path.map((f) => f.name).join(" / ") })).sort((a, b) => a.text.localeCompare(b.text)) : [];
  const takeOut = async (folderId: string) => {
    try { await setInFolder([photo.id], folderId, false); notify(t("Taken out of this folder")); onChanged(); } catch (e) { notify(errorText(e), true); }
  };
  const [sharedWith, setSharedWith] = useState<{ id: string; username: string }[]>([]);
  useEffect(() => { if (photo.mine) api<{ sharedWith: { id: string; username: string }[] }>("GET", `/api/photos/${encodeURIComponent(photo.id)}`).then((r) => setSharedWith(r.sharedWith), () => {}); }, [photo.id, photo.mine]);

  // dates are kept as the camera's local time (stored as UTC), so they are edited as UTC parts too
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const saveDate = async () => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(editingDate ?? "");
    if (!m) return;
    const at = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
    try { await api("PATCH", `/api/photos/${encodeURIComponent(photo.id)}`, { takenAt: at }); notify(t("Date changed")); setEditingDate(null); onChanged(); } catch (e) { notify(errorText(e), true); }
  };
  const saveCaption = async () => {
    if (caption.trim() === photo.caption) return;
    try { await api("PATCH", `/api/photos/${encodeURIComponent(photo.id)}`, { caption: caption.trim() }); notify(t("Saved")); onChanged(); } catch (e) { notify(errorText(e), true); }
  };
  const unshare = async (userId: string) => {
    try { await api("POST", "/api/photos/share", { ids: [photo.id], people: [userId], share: false }); setSharedWith((s) => s.filter((x) => x.id !== userId)); onChanged(); } catch (e) { notify(errorText(e), true); }
  };

  // read first: the date, caption, folders and details; the fields and buttons that change it only after Edit
  if (!photo.mine || !changing) return <>
    <div className="flex items-start gap-2 text-sm"><CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{photoDate(when(photo))}{photo.takenAt ? `, ${clockAt(photo.takenAt)}` : ""}</div>
        <div className="text-xs text-muted-foreground">{[photo.width && photo.height ? `${photo.width} × ${photo.height}` : "", photo.mine ? "" : t("From {x}", { x: photo.owner })].filter(Boolean).join(" · ")}</div>
        {photo.name && <div className="truncate text-xs text-muted-foreground" translate="no">{photo.name}</div>}</div>
      {photo.mine && <Button size="sm" variant="outline" className="shrink-0" onClick={() => (onEdit ? onEdit() : setChanging(true))}><Pencil />{t("Edit")}</Button>}</div>

    {photo.caption && <p className="text-sm whitespace-pre-wrap" translate="no">{photo.caption}</p>}

    {photo.mine && <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{t("Folders")}</span>
      {paths.length ? paths.map((f) => <button key={f.id} type="button" className="flex min-w-0 items-center gap-1.5 text-left text-sm hover:underline" onClick={() => go(folderPath(f.id))}>
        <FolderIcon className="size-4 shrink-0 text-muted-foreground" /><span className="truncate" translate="no">{f.text}</span></button>)
        : <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><FolderIcon className="size-4 shrink-0" />{t("Not in a folder")}</div>}
    </div>}

    {photo.mine && photo.edited && <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Crop className="size-3.5 shrink-0" />{t("Edited: the original is kept")}</div>}

    <FileDetails photo={photo} />

    {photo.mine && sharedWith.length > 0 && <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-sm font-medium"><Users className="size-4" />{t("Shared with")}</div>
      {sharedWith.map((u) => <div key={u.id} className="text-sm" translate="no">{u.username}</div>)}
    </div>}
  </>;

  return <>
    <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{photo.kind === "video" ? t("Edit video") : t("Edit photo")}</span>
      <Button size="sm" onClick={() => { void saveCaption(); setEditingDate(null); if (onDone) onDone(); else setChanging(false); }}><Check />{t("Done")}</Button></div>

    <div className="flex items-start gap-2 text-sm"><CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        {editingDate !== null
          ? <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void saveDate(); }}>
            <Input type="datetime-local" value={editingDate} onChange={(e) => setEditingDate(e.target.value)} className="h-8" autoFocus />
            <div className="flex gap-1.5"><Button type="submit" size="sm" disabled={!editingDate}>{t("Save")}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditingDate(null)}>{t("Cancel")}</Button></div>
          </form>
          : <div className="flex items-center gap-1"><span className="font-medium">{photoDate(when(photo))}{photo.takenAt ? `, ${clockAt(photo.takenAt)}` : ""}</span>
            <Button size="icon" variant="ghost" className="size-6 text-muted-foreground" title={t("Change the date")} aria-label={t("Change the date")} onClick={() => setEditingDate(toLocalInput(when(photo)))}><Pencil className="size-3.5" /></Button></div>}
        {photo.name && <div className="truncate text-xs text-muted-foreground" translate="no">{photo.name}</div>}</div></div>

    <Textarea rows={2} value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={() => void saveCaption()} maxLength={500} placeholder={t("Add a caption")} />

    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{t("Folders")}</span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setMoving("add")}><FolderPlus />{t("Add")}</Button>
          <Button size="sm" variant="secondary" onClick={() => setMoving("move")}><FolderInput />{t("Move")}</Button></div></div>
      {paths.length ? paths.map((f) => <div key={f.id} className="flex items-center justify-between gap-2">
        <button type="button" className="flex min-w-0 items-center gap-1.5 text-left text-sm hover:underline" onClick={() => go(folderPath(f.id))}>
          <FolderIcon className="size-4 shrink-0 text-muted-foreground" /><span className="truncate" translate="no">{f.text}</span></button>
        <Button size="icon" variant="ghost" className="size-7 shrink-0 text-muted-foreground" title={t("Take out of this folder")} aria-label={t("Take out of this folder")} onClick={() => void takeOut(f.id)}><X className="size-3.5" /></Button>
      </div>) : <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><FolderIcon className="size-4 shrink-0" />{t("Not in a folder")}</div>}
      {moving && <MoveDialog mode={moving} ids={[photo.id]} current={paths.length === 1 ? paths[0]!.id : null} onClose={() => setMoving(null)} onDone={onChanged} />}
    </div>

    {photo.kind !== "video" && <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 flex-col"><span className="text-sm font-medium">{t("Crop and rotate")}</span>
        {photo.edited && <span className="text-xs text-muted-foreground">{t("Edited: the original is kept")}</span>}</div>
      <Button size="sm" variant="secondary" onClick={() => setEditing(true)}><Crop />{t("Crop")}</Button>
      {editing && <PhotoEditor photo={photo} onClose={() => setEditing(false)} onSaved={onChanged} />}
    </div>}

    {sharedWith.length > 0 && <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-sm font-medium"><Users className="size-4" />{t("Shared with")}</div>
      {sharedWith.map((u) => <div key={u.id} className="flex items-center justify-between gap-2 text-sm"><span translate="no">{u.username}</span>
        <Button size="sm" variant="ghost" onClick={() => void unshare(u.id)}>{t("Stop sharing")}</Button></div>)}
    </div>}

    <div className="mt-auto border-t pt-3">
      {photo.trashedAt ? <Button variant="outline" onClick={async () => {
        try { await api("POST", "/api/photos/restore", { ids: [photo.id] }); notify(plural(1, "{n} restored", "{n} restored")); onDeleted(); } catch (e) { notify(errorText(e), true); }
      }}><RotateCcw />{t("Restore")}</Button>
      : <ConfirmButton confirmText={t("Move it to the trash? You can restore it for 30 days.")} onConfirm={async () => {
        try { await api("POST", "/api/photos/delete", { ids: [photo.id] }); notify(plural(1, "{n} moved to the trash", "{n} moved to the trash")); onDeleted(); } catch (e) { notify(errorText(e), true); }
      }}><Trash2 />{photo.kind === "video" ? t("Delete video") : t("Delete photo")}</ConfirmButton>}</div>
  </>;
}
