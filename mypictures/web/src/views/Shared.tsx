/** Photos others shared with you, and the links you made (with how often they were opened, and stop / remove). */
import { Ban, Images, Link2, Lock, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { PhotoGrid, Viewer } from "@/components/photo-bits";
import { PhotoDetails } from "@/components/photo-details";
import { api, errorText } from "@/lib/api";
import { dateText, plural, t } from "@/lib/i18n";
import { fileUrl, listPhotos, type Link, type Photo } from "@/lib/photos";
import { notify } from "@/lib/toast";

const day = (ms: number) => dateText(new Date(ms).toISOString().slice(0, 10));

export default function Shared() {
  const [tab, setTab] = useState<"with-me" | "links">(() => (location.hash.includes("links") ? "links" : "with-me"));
  return <>
    <PageHeader title={t("Shared")} action={<div className="segmented" role="group" aria-label={t("Shared")}>
      <button type="button" aria-pressed={tab === "with-me"} onClick={() => setTab("with-me")}>{t("Shared with me")}</button>
      <button type="button" aria-pressed={tab === "links"} onClick={() => setTab("links")}>{t("My links")}</button>
    </div>} />
    {tab === "with-me" ? <WithMe /> : <Links />}
  </>;
}

function WithMe() {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = () => listPhotos({ scope: "shared" }).then((r) => setPhotos(r.photos), (e) => { notify(errorText(e), true); setPhotos([]); });
  useEffect(() => { void load(); }, []);
  if (!photos) return <Loading />;
  if (!photos.length) return <EmptyState icon={Images} title={t("Nothing shared with you yet")}>{t("When someone on this app shares photos with you, they show here.")}</EmptyState>;
  return <>
    <PhotoGrid photos={photos} src={(p) => fileUrl(p.id, p.hasThumb ? "thumb" : "full")} onOpen={setOpen}
      badge={(p) => <span className="rounded-full bg-black/55 px-1.5 py-0.5 text-[11px] text-white" translate="no">{p.owner}</span>} />
    {open !== null && <Viewer photos={photos} start={open} src={(p) => fileUrl(p.id, "full")} downloadHref={(p) => `${fileUrl(p.id, "full")}?download=1`} onClose={() => setOpen(null)}>
      {(p) => <PhotoDetails key={p.id} photo={p} onChanged={() => void load()} onDeleted={() => setOpen(null)} />}
    </Viewer>}
  </>;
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
          <div className="flex items-center gap-1.5 truncate font-medium">{l.password && <Lock className="size-3.5 shrink-0 text-muted-foreground" />}<span className="truncate" translate="no">{l.title || t("Untitled link")}</span></div>
          <div className="text-xs text-muted-foreground">{[plural(l.count, "{n} photo", "{n} photos"), t("made {x}", { x: day(l.createdAt) }), state, plural(l.views, "opened {n} time", "opened {n} times"), l.allowDownload ? t("downloads on") : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <ConfirmButton confirmText={l.revoked ? t("Remove from the list?") : t("Stop this link?")} onConfirm={() => stop(l)}>
          {l.revoked ? <><Trash2 />{t("Remove")}</> : <><Ban />{t("Stop")}</>}</ConfirmButton>
      </div>;
    })}
  </div>;
}
