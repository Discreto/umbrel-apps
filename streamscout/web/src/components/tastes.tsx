/** What you like, for recommendations: genres to like or skip (tap a chip: like → skip → neither),
 *  a minimum rating and how recent. Used on the first visit (Home) and in Settings. */
import { Check, Loader2, Minus } from "lucide-react";
import { useState } from "react";
import { ErrorText, Field } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useData } from "@/lib/data";
import { GENRES, RATINGS, SINCE } from "@/lib/genres";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function TastesForm({ submitLabel = "Save", onSaved }: { submitLabel?: string; onSaved?: () => void }) {
  const { settings, save } = useData();
  const [like, setLike] = useState<string[]>(settings.recGenres);
  const [avoid, setAvoid] = useState<string[]>(settings.recAvoid);
  const [minRating, setMinRating] = useState(settings.recMinRating);
  const [since, setSince] = useState(settings.recSince);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cycle = (g: string) => {
    if (like.includes(g)) { setLike(like.filter((x) => x !== g)); setAvoid([...avoid, g]); }
    else if (avoid.includes(g)) setAvoid(avoid.filter((x) => x !== g));
    else setLike([...like, g]);
  };
  const sinceOptions = SINCE();
  if (!sinceOptions.some(([v]) => v === since)) sinceOptions.push([since, `Since ${since}`]);
  return <form className="flex flex-col gap-5" onSubmit={async (e) => {
    e.preventDefault(); setError(""); setBusy(true);
    try { await save({ recGenres: like, recAvoid: avoid, recMinRating: minRating, recSince: since, recOnboarded: true }); notify("Your tastes are saved"); onSaved?.(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }}>
    <div className="grid gap-2">
      <div className="text-sm font-medium">Genres <span className="font-normal text-muted-foreground">· tap once to like, twice to skip</span></div>
      <div className="flex flex-wrap gap-2">{GENRES.map(([g, label]) => {
        const on = like.includes(g), off = avoid.includes(g);
        return <button key={g} type="button" onClick={() => cycle(g)} aria-pressed={on ? "true" : off ? "mixed" : "false"}
          className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
            on ? "border-primary bg-primary text-primary-foreground" : off ? "border-destructive/40 bg-destructive/[0.06] text-destructive line-through" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
          {on ? <Check className="size-3.5" /> : off ? <Minus className="size-3.5" /> : null}{label}</button>;
      })}</div>
      <p className="text-xs text-muted-foreground">No genres liked means every genre (except the ones you skip).</p>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 lg:max-w-2xl">
      <Field label="Minimum rating (TMDB)"><NativeSelect value={minRating} onChange={(e) => setMinRating(Number(e.target.value))}>
        {RATINGS.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label="How recent"><NativeSelect value={since} onChange={(e) => setSince(Number(e.target.value))}>
        {sinceOptions.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l.startsWith("Since ") ? t("Since {x}", { x: String(v) }) : t(l)}</NativeSelectOption>)}</NativeSelect></Field>
    </div>
    <ErrorText msg={error} />
    <div><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{submitLabel}</Button></div>
  </form>;
}
