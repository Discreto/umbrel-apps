/** A trip's settings: its name, its cover photo, and deleting it. */
import { ImagePlus, Loader2, Settings2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmButton, ErrorText, Field, FormPanel } from "@/components/kit/blocks";
import { TripCover, uploadCover } from "@/components/trip-cover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError, errorText } from "@/lib/api";
import { flightsChanged } from "@/lib/flights";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { getTrip, type Trip } from "@/lib/trips";

export function TripSettings({ trip: first, onClose }: { trip: Trip; onClose: () => void }) {
  const { go } = useNav();
  const [trip, setTrip] = useState(first);
  const [name, setName] = useState(first.name), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const url = `/api/trips/${encodeURIComponent(trip.id)}`;
  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true); setError("");
    try { await what(); notify(done); flightsChanged(); return true; }
    catch (e) { setError(e instanceof ApiError || !(e instanceof Error) ? errorText(e) : e.message); return false; }
    finally { setBusy(false); }
  };
  const photo = async (what: () => Promise<unknown>, done: string) => { if (await run(what, done)) setTrip((await getTrip(trip.id)).trip); };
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
      <div className="relative h-40 overflow-hidden rounded-xl"><TripCover trip={trip} /></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}><ImagePlus />{trip.cover ? t("Change photo") : t("Choose a photo")}</Button>
        {trip.cover && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void photo(() => api("DELETE", `${url}/cover`), t("Photo removed"))}>{t("Remove photo")}</Button>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void photo(() => uploadCover(trip.id, f), t("Photo saved")); }} />
      <span className="text-xs font-normal text-muted-foreground">{t("Without a photo the cover is a map of where you land. Photos stay on your Umbrel.")}</span>
    </div>
    <ErrorText msg={error} />
  </FormPanel>;
}
