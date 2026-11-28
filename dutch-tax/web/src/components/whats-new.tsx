import { ArrowRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LATEST, RELEASES, hasUnseenRelease, markReleasesSeen } from "@/lib/changelog";
import { dateLabel } from "@/lib/changelog";
import { useNav } from "@/lib/router";

/** "What's new" button. Opens the short way (latest release at a glance); "See all updates" opens the long way.
 *  A dot shows until you've looked at the latest release. variant="nav" for the sidebar, "icon" for the phone header. */
export function WhatsNewButton({ variant }: { variant: "nav" | "icon" }) {
  const { go } = useNav();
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
        <div className="border-t pt-4">
          <div className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Earlier</div>
          <ul className="flex flex-col gap-1.5 text-sm">{RELEASES.slice(1, 4).map((r) => <li key={r.version} className="flex items-baseline gap-3">
            <span className="w-14 shrink-0 text-muted-foreground tabular-nums">{dateLabel(r.date).replace(/ \d{4}$/, "")}</span><span className="min-w-0 flex-1 truncate">{r.title}</span><span className="text-xs text-muted-foreground">v{r.version}</span></li>)}</ul>
        </div>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          <Button onClick={() => { setOpen(false); go("whatsnew"); }}>See all updates<ArrowRight /></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}

