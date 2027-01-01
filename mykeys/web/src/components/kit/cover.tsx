/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  Covers (first made for MyTrips): the large cover at the top of a start screen with the one thing that matters
 *  now, and the same shaded picture for smaller cards. Text on a cover is white, so every cover has the same dark
 *  shade towards the bottom. */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** What lies behind the text. Pass a picture as `src` (`blur` for one too small to fill it), your own content as
 *  children, or neither: then it is a calm colour, the `hue` given or one that is always the same for the same `seed`,
 *  with a large faint `icon`. */
export function Cover({ src, blur, seed = "", hue, icon: I, children, className }: { src?: string | null; blur?: boolean; seed?: string; hue?: number; icon?: LucideIcon; children?: ReactNode; className?: string }) {
  let h = hue ?? 0;
  if (hue === undefined) for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <div className={cn("cover absolute inset-0 overflow-hidden bg-neutral-700", className)}
    style={src || children ? undefined : { background: `radial-gradient(90% 120% at 85% 0%, hsl(${(h + 25) % 360} 45% 58%), transparent 70%), linear-gradient(135deg, hsl(${h} 38% 44%), hsl(${(h + 335) % 360} 40% 24%))` }}>
    {src && <img src={src} alt="" className={cn("size-full object-cover", blur && "scale-125 blur-2xl")} />}
    {children}
    {I && !src && !children && <I aria-hidden className="absolute -top-6 -right-6 size-64 text-white opacity-15 sm:size-80" strokeWidth={1} />}
    <div className="absolute inset-0 bg-linear-to-t from-black/75 via-black/25 to-black/20" />
  </div>;
}

/** A small label on a cover. */
export const CoverPill = ({ children, className }: { children: ReactNode; className?: string }) =>
  <span className={cn("rounded-full bg-black/40 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white backdrop-blur-md", className)}>{children}</span>;

/** The large cover: a label (and a button) at the top; a line, the title and a ticket of figures at the bottom.
 *  With onOpen, a press anywhere on it opens the thing it shows. */
export function Hero({ cover, label, action, kicker, title, titleClass, translateTitle, onOpen, note, aside, className, children }: {
  cover: ReactNode; label: ReactNode; action?: ReactNode; kicker?: ReactNode; title: ReactNode; titleClass?: string;
  /** false: the title is someone's own words, never translated */
  translateTitle?: boolean; onOpen?: () => void; note?: ReactNode;
  /** next to the title on a wide screen, e.g. a poster */
  aside?: ReactNode; className?: string;
  /** HeroCells, usually three */
  children?: ReactNode;
}) {
  return <section className={cn("hero relative isolate flex min-h-[340px] min-w-0 flex-col justify-between gap-6 overflow-hidden rounded-[28px] p-4 text-white sm:min-h-[380px] sm:p-6", className)}>
    <div className="absolute inset-0 -z-10">{cover}</div>
    <div className="flex items-start justify-between gap-3">
      <span className="eyebrow rounded-full bg-black/40 px-3 py-1.5 backdrop-blur-md">{label}</span>
      {action && <div className="relative z-10 flex items-center gap-2">{action}</div>}
    </div>
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0">
          {kicker && <div className="mb-2 flex min-w-0 items-center gap-2 text-sm font-medium">{kicker}</div>}
          <h1 className={cn("line-clamp-2 text-4xl font-semibold tracking-tight break-words sm:text-5xl", titleClass)} translate={translateTitle === false ? "no" : undefined}>
            {onOpen ? <button type="button" onClick={onOpen} className="text-left after:absolute after:inset-0">{title}</button> : title}</h1>
          {note && <div className="mt-2 text-sm text-white/80">{note}</div>}
        </div>
        {aside && <div className="hidden shrink-0 sm:block">{aside}</div>}
      </div>
      {children && <div className="ticket grid auto-cols-fr grid-flow-col rounded-2xl bg-black/35 py-3 backdrop-blur-xl sm:py-4 [&>*+*]:border-l [&>*+*]:border-dashed [&>*+*]:border-white/30">{children}</div>}
    </div>
  </section>;
}

/** One figure on the ticket: a spaced label, a large value and, under it, a small unit. */
export function HeroCell({ label, value, unit, children, className }: { label: ReactNode; value?: ReactNode; unit?: ReactNode; children?: ReactNode; className?: string }) {
  return <div className={cn("flex min-w-0 flex-col items-center gap-1 px-2 text-center", className)}>
    <span className="eyebrow max-w-full truncate opacity-70">{label}</span>
    <div className="flex max-w-full min-w-0 flex-1 items-center justify-center gap-2 sm:gap-3">
      {children ?? <span className="flex max-w-full min-w-0 flex-col items-center"><span className="privacy-sensitive max-w-full truncate text-lg leading-tight font-semibold tabular-nums sm:text-2xl">{value}</span>
        {unit && <span className="eyebrow max-w-full truncate opacity-70">{unit}</span>}</span>}
    </div>
  </div>;
}

/** The round button on a cover (e.g. a pencil). */
export function CoverButton({ label, children, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button type="button" aria-label={label} title={label} {...props} className="flex size-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md hover:bg-black/60 [&_svg]:size-4">{children}</button>;
}
