/** A trip's cover: its photo (found, chosen or uploaded), else a map of where it goes, else a plain colour. Text on it is white, so every
 *  cover has the same dark shade towards the bottom. */
import { project } from "@/components/route-map";
import { request } from "@/lib/api";
import { t } from "@/lib/i18n";
import { MapCreditShort, MapTiles } from "@/lib/maps";
import type { Trip } from "@/lib/trips";
import { useSize } from "@/lib/use-size";
import { cn } from "@/lib/utils";

const COVER_ZOOM = 9;
type CoverTrip = Pick<Trip, "id" | "cover" | "legs" | "destination">;
const coverUrl = (trip: CoverTrip) => `/api/trips/${encodeURIComponent(trip.id)}/cover?v=${encodeURIComponent(trip.cover ?? "")}`;
/** The airport where the trip goes: the one in its destination, else where the first flight lands. */
const landing = (trip: CoverTrip) => (trip.legs.find((l) => l.to.city && l.to.city === trip.destination.city) ?? trip.legs[0])?.to;

export function TripCover({ trip, className }: { trip: CoverTrip; className?: string }) {
  const { ref, w, h } = useSize<HTMLDivElement>();
  const at = trip.cover ? undefined : landing(trip);
  const c = at && project(at.lon, at.lat, COVER_ZOOM);
  return <div ref={ref} className={cn("cover absolute inset-0 overflow-hidden bg-neutral-700", className)}>
    {trip.cover && <img src={coverUrl(trip)} alt="" className="size-full object-cover" />}
    {c && w > 0 && <div className="cover-map absolute inset-0"><MapTiles ox={c.x - w / 2} oy={c.y - h / 2} w={w} h={h} z={COVER_ZOOM} /></div>}
    <div className="absolute inset-0 bg-linear-to-t from-black/75 via-black/25 to-black/20" />
    {c && <span className="absolute right-2 bottom-1 text-[10px] text-white/70" translate="no"><MapCreditShort /></span>}
  </div>;
}

/** Who took a photo from Wikimedia Commons and under which licence, with links to both. */
export function PhotoCredit({ credit: c, className }: { credit: NonNullable<Trip["credit"]>; className?: string }) {
  const link = (href: string, text: string) => <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{text}</a>;
  return <span className={className}>{t("Photo")}: <span translate="no">{link(c.page, c.author)}, {c.licenseUrl ? link(c.licenseUrl, c.license) : c.license}</span></span>;
}

const LONG_SIDE = 1600;
/** Shrinks a picture and saves it anew as JPEG (which also drops its GPS position), then sends it. */
export async function uploadCover(tripId: string, file: File): Promise<void> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(t("This picture can't be opened here. Try a JPEG or PNG.")); }
  const k = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * k)); canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error(t("This picture can't be opened here. Try a JPEG or PNG."));
  await request("PUT", `/api/trips/${encodeURIComponent(tripId)}/cover`, undefined, { rawBody: blob, headers: { "content-type": "image/jpeg" } });
}
