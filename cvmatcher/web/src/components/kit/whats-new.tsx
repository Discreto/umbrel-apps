/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  What's new: a button with a pop-up for the latest release (the short way) and a full screen with
 *  every release (the long way). Releases come from this app's own src/lib/changelog.ts. */
import { ArrowRight, ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { APP } from "@/app.config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LATEST, RELEASES, hasUnseenRelease, markReleasesSeen, type Release } from "@/lib/changelog";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-11-28" → "28 Nov 2026". */
export const dateLabel = (d: string | null | undefined) => (d ? `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : "–");
const monthOf = (iso: string) => `${MONTH_NAMES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
const shortDate = (iso: string) => dateLabel(iso).replace(/ \d{4}$/, "");

/** "What's new" button. Opens the short way (latest release at a glance); "See all updates" opens the long way.
 *  A dot shows until you've looked at the latest release. variant="nav" for a sidebar row, "icon" for the rail and phone header. */
export function WhatsNewButton({ variant, onSeeAll }: { variant: "nav" | "icon"; onSeeAll: () => void }) {
  const [open, setOpen] = useState(false);
  const [unseen, setUnseen] = useState(hasUnseenRelease);
  useEffect(() => { const on = () => setUnseen(false); window.addEventListener("releases-seen", on); return () => window.removeEventListener("releases-seen", on); }, []);
  const show = () => { setOpen(true); markReleasesSeen(); setUnseen(false); };
  const dot = unseen && <span className="whats-new-dot absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background" />;
  return <>
    {variant === "nav"
      ? <button onClick={show} className="whats-new relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-background/50 hover:text-foreground dark:hover:bg-white/[0.04]">
          <Sparkles className="size-[18px]" />What's new{unseen && <span className="ml-auto rounded-full bg-primary px-1.5 py-px text-[10px] font-medium text-primary-foreground">New</span>}</button>
      : <Button variant="ghost" size="icon" className="whats-new relative text-muted-foreground" aria-label="What's new" title="What's new" onClick={show}><Sparkles />{dot}</Button>}
    {open && <Dialog open onOpenChange={setOpen}>
      <DialogContent className="whats-new-dialog gap-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" />What's new</DialogTitle>
          <DialogDescription className="flex items-center gap-2"><Badge variant="secondary">Latest</Badge>{dateLabel(LATEST.date)} · v{LATEST.version}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="text-lg leading-snug font-medium">{LATEST.title}</div>
          <p className="text-sm text-muted-foreground">{LATEST.summary}</p>
          <ul className="ml-5 list-disc space-y-1.5 text-sm leading-relaxed marker:text-primary">{LATEST.items.slice(0, 3).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        {RELEASES.length > 1 && <div className="border-t pt-4">
          <div className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Earlier</div>
          <ul className="flex flex-col gap-1.5 text-sm">{RELEASES.slice(1, 4).map((r) => <li key={r.version} className="flex items-baseline gap-3">
            <span className="w-14 shrink-0 text-muted-foreground tabular-nums">{shortDate(r.date)}</span><span className="min-w-0 flex-1 truncate">{r.title}</span><span className="text-xs text-muted-foreground">v{r.version}</span></li>)}</ul>
        </div>}
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          <Button onClick={() => { setOpen(false); onSeeAll(); }}>See all updates<ArrowRight /></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}

/** The long way: every release, newest first. The latest one in full, the rest per month, tap to expand. */
export function WhatsNewPage() {
  useEffect(() => { markReleasesSeen(); window.dispatchEvent(new Event("releases-seen")); }, []);
  const earlier = RELEASES.slice(1);
  const months = [...new Set(earlier.map((r) => monthOf(r.date)))];
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="relative overflow-hidden rounded-xl border bg-card px-6 py-6 shadow-xs md:px-8">
        <div aria-hidden className="absolute inset-y-0 right-0 hidden w-72 items-end justify-end gap-3 pr-6 sm:flex [mask-image:linear-gradient(to_left,black_40%,transparent)]">
          {[40, 62, 84].map((h, i) => <div key={h} className="w-14 rounded-t-lg bg-gradient-to-t from-primary/5 to-primary/30" style={{ height: `${h}%`, opacity: 0.5 + i * 0.25 }} />)}
        </div>
        <div className="relative">
          <div className="text-xs font-medium tracking-[0.14em] text-primary uppercase">{APP.name}</div>
          <h1 className="mt-1 text-3xl font-medium tracking-tight">What's new</h1>
          <p className="mt-1 text-muted-foreground">Every release, newest first.</p>
        </div>
      </div>

      <Card className="latest gap-3 border-primary/30 bg-primary/[0.04] shadow-xs">
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center gap-3 text-sm text-muted-foreground"><Badge variant="secondary">Latest</Badge><span>{dateLabel(LATEST.date)}</span><span>v{LATEST.version}</span></div>
          <h2 className="text-2xl font-medium tracking-tight">{LATEST.title}</h2>
          <ul className="ml-5 list-disc space-y-2 leading-relaxed marker:text-primary">{LATEST.items.map((t) => <li key={t}>{t}</li>)}</ul>
        </CardContent>
      </Card>

      {months.map((m, mi) => {
        const list = earlier.filter((r) => monthOf(r.date) === m);
        return <Collapsible key={m} defaultOpen={mi === 0} className="group/month">
          <CollapsibleTrigger className="flex w-full items-center gap-2 py-2 text-left">
            <ChevronDown className="size-5 text-muted-foreground transition-transform group-data-[state=closed]/month:-rotate-90" />
            <span className="text-lg font-medium tracking-tight">{m}</span>
            <span className="ml-auto text-sm text-muted-foreground">{list.length} update{list.length === 1 ? "" : "s"}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ol className="relative mt-2 ml-2.5 border-l pl-0">
              {list.map((r, i) => <ReleaseRow key={r.version} r={r} defaultOpen={mi === 0 && i === 0} />)}
            </ol>
          </CollapsibleContent>
        </Collapsible>;
      })}
    </div>
  );
}

function ReleaseRow({ r, defaultOpen }: { r: Release; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return <li className="release relative pb-1 pl-7">
    <span className="absolute top-4 -left-[7px] size-3.5 rounded-full border-2 border-primary bg-background" />
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full items-baseline gap-4 rounded-lg px-2 py-3 text-left hover:bg-accent/50">
        <span className="w-14 shrink-0 text-sm text-muted-foreground tabular-nums">{shortDate(r.date)}</span>
        <span className="min-w-0 flex-1 font-medium">{r.title}</span>
        <span className="text-sm text-muted-foreground tabular-nums">v{r.version}</span>
        <ChevronRight className={cn("size-4 shrink-0 self-center text-muted-foreground transition-transform", open && "rotate-90")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="pr-2 pb-3 pl-[5.5rem] max-sm:pl-2">
        <p className="mb-2 text-sm text-muted-foreground">{r.summary}</p>
        <ul className="ml-5 list-[circle] space-y-1.5 text-sm leading-relaxed">{r.items.map((t) => <li key={t}>{t}</li>)}</ul>
      </CollapsibleContent>
    </Collapsible>
  </li>;
}
