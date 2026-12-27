/** A trip's settings: its name, its cover photo, and deleting it. */
import { ImagePlus, Images, Loader2, Settings2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmButton, ErrorText, Field, FormPanel } from "@/components/kit/blocks";
import { PhotoPicker } from "@/components/photo-picker";
import { PhotoCredit, TripCover, uploadCover } from "@/components/trip-cover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError, errorText } from "@/lib/api";
import { flightsChanged } from "@/lib/flights";
import { regionName, t } from "@/lib/i18n";
import { useMapPrefs } from "@/lib/maps";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { getTrip, useFinding, type Trip } from "@/lib/trips";

export function TripSettings({ trip: first, onClose }: { trip: Trip; onClose: () => void }) {
  const { go } = useNav();
  const [trip, setTrip] = useState(first);
  const [name, setName] = useState(first.name), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false), autoPhotos = useMapPrefs()?.autoPhotos;
  const file = useRef<HTMLInputElement>(null);
  const url = `/api/trips/${encodeURIComponent(trip.id)}`;
  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true); setError("");
    try { await what(); notify(done); flightsChanged(); return true; }
    catch (e) { setError(e instanceof ApiError || !(e instanceof Error) ? errorText(e) : e.message); return false; }
    finally { setBusy(false); }
  };
  const photo = async (what: () => Promise<unknown>, done: string) => { if (await run(what, done)) setTrip((await getTrip(trip.id)).trip); };
  useFinding(trip.finding, () => void getTrip(trip.id).then((r) => { setTrip(r.trip); if (!r.trip.finding) flightsChanged(); }, () => {}));
  const save = async () => { if (await run(() => api("PATCH", url, { name: name.trim() }), t("Saved"))) onClose(); };
  const remove = async () => { if (await run(() => api("DELETE", url), t("Trip deleted"))) { onClose(); go(trip.over ? "past-trips" : "trips"); } };

  return <FormPanel title={<><Settings2 className="size-4" />{t("Trip settings")}</>} onClose={onClose}
    footer={<>
      <ConfirmButton size="default" className="mr-auto" disabled={busy} confirmText={t("Delete this trip and everything in it?")} onConfirm={() => void remove()}><Trash2 />{t("Delete trip")}</ConfirmButton>
      <Button disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button>
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    </>}>
    <Field label={t("Name")} hint={t("Leave it empty to name the trip after where it goes ({x}).", { x: trip.destination.city || t("Trip") })}>
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={trip.destination.city} /></Field>
    <div className="grid gap-2 text-sm font-medium"><span className="leading-none">{t("Cover photo")}</span>
      <div className="relative h-40 overflow-hidden rounded-xl"><TripCover trip={trip} />
        {trip.finding && <span className="absolute inset-0 flex items-center justify-center gap-2 text-white"><Loader2 className="size-4 animate-spin" />{t("Looking for a photo…")}</span>}</div>
      {trip.credit && <PhotoCredit credit={trip.credit} className="text-xs font-normal text-muted-foreground" />}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-expanded={picking} onClick={() => setPicking(!picking)}><Images />{t("Choose a photo")}</Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}><ImagePlus />{t("Upload your own")}</Button>
        {trip.coverKind !== "map" && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void photo(() => api("POST", `${url}/cover`, { map: true }), t("Saved"))}>{t("Use a map")}</Button>}
        {trip.coverKind !== "auto" && autoPhotos && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void photo(() => api("DELETE", `${url}/cover`), t("Saved"))}>{t("Find one for me")}</Button>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void photo(() => uploadCover(trip.id, f), t("Photo saved")); }} />
      {picking && <PhotoPicker tripId={trip.id} place={trip.destination.city || regionName(trip.destination.country)} busy={busy} onPick={(id) => void photo(() => api("POST", `${url}/cover`, { photo: id }), t("Photo saved"))} />}
      <span className="text-xs font-normal text-muted-foreground">{t("Photos you upload stay on your Umbrel.")}</span>
    </div>
    <ErrorText msg={error} />
  </FormPanel>;
}
