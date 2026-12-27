/** Settings → Maps and photos: how every map looks, and whether trips get a photo of the place by themselves. */
import { Check, Map } from "lucide-react";
import { Section } from "@/components/kit/blocks";
import { Checkbox } from "@/components/ui/checkbox";
import { errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { saveMapPrefs, STYLES, tileUrl, toneOf, useMapPrefs, type MapPrefs } from "@/lib/maps";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function MapSettings() {
  const p = useMapPrefs();
  if (!p) return null;
  const save = async (change: Partial<MapPrefs>) => { try { await saveMapPrefs({ ...p, ...change }); notify(t("Saved")); } catch (e) { notify(errorText(e), true); } };
  return <Section title={<><Map className="size-4" />{t("Maps and photos")}</>} contentClassName="flex flex-col gap-5" description={t("How the maps look on your trips, flights and statistics.")}>
    <div role="radiogroup" aria-label={t("Map style")} className="grid grid-cols-2 gap-3 md:grid-cols-3">{STYLES.map((s) => {
      const on = s.id === p.style;
      return <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => { if (!on) void save({ style: s.id }); }}
        className={cn("flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md", on && "border-primary ring-2 ring-primary")}>
        <span className="relative block h-24 w-full overflow-hidden bg-muted">
          {/* around Setúbal, south of Lisbon: sea, towns and hills in one tile */}
          <img src={tileUrl(s.id, 9, 243, 196)} alt="" draggable={false} className={cn("size-full object-cover", toneOf(s.id))} />
          {on && <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-4" /></span>}
        </span>
        <span className="flex flex-col gap-0.5 p-3"><span className="text-sm font-medium">{t(s.label)}</span><span className="text-xs text-muted-foreground">{t(s.what)}</span></span>
      </button>; })}</div>
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={p.autoPhotos} onCheckedChange={(v) => void save({ autoPhotos: v === true })} />{t("Find a cover photo for each trip")}</label>
      <p className="text-xs text-muted-foreground">{t("Your Umbrel looks up the city or country on Wikipedia and Wikimedia Commons. Only the place name is sent.")}</p>
    </div>
  </Section>;
}
