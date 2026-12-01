/** Country flags, the same in every app: SVG images (emoji flags don't exist on Windows). */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { FLAG_SVGS } from "./flags";

const SIZE = { xs: "h-2.5", sm: "h-3", md: "h-3.5", lg: "h-6", xl: "h-10" } as const;
export type FlagSize = keyof typeof SIZE;
const src = (code: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FLAG_SVGS[code]!)}`;
export const hasFlag = (code: string | null | undefined) => !!code && !!FLAG_SVGS[code.toUpperCase()];

/** One flag. `name` is the country's name, shown as a tooltip and read by screen readers. */
export function Flag({ code, name, size = "md", className, style }: { code: string | null | undefined; name?: string; size?: FlagSize; className?: string; style?: CSSProperties }) {
  const cc = (code || "").toUpperCase();
  if (!cc) return null;
  if (!FLAG_SVGS[cc]) return <span className={cn("inline-flex shrink-0 items-center text-xs font-medium text-muted-foreground", className)} title={name}>{cc}</span>;
  return <img className={cn("inline-block w-auto shrink-0 rounded-[3px] object-cover ring-1 ring-border", SIZE[size], className)} alt={name || cc} title={name || cc} src={src(cc)} style={style} />;
}

/** A flag and the country's name, on one line. */
export function CountryLabel({ code, name, size = "md", className }: { code: string; name: string; size?: FlagSize; className?: string }) {
  return <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)}><Flag code={code} name={name} size={size} />{name}</span>;
}

/**
 * Several countries in one badge (e.g. a holiday across countries): the flags fanned out like a small stack
 * of cards, the first one on top. More than four show as "+n".
 */
export function FlagStack({ codes, names, size = "lg", className }: { codes: string[]; names?: Record<string, string>; size?: FlagSize; className?: string }) {
  const list = [...new Set(codes.map((c) => c.toUpperCase()))].filter(Boolean);
  if (list.length <= 1) return <Flag code={list[0]} name={list[0] ? names?.[list[0]] : undefined} size={size} className={className} />;
  const shown = list.slice(0, 4), more = list.length - shown.length;
  const title = list.map((c) => names?.[c] || c).join(", ");
  const angles = shown.length === 2 ? [-8, 8] : shown.length === 3 ? [-12, 0, 12] : [-15, -5, 5, 15];
  return <span className={cn("relative inline-flex shrink-0 items-center justify-center", size === "xl" ? "h-12 w-16" : size === "lg" ? "h-8 w-11" : "h-5 w-7", className)} title={title} role="img" aria-label={title}>
    {[...shown].reverse().map((c, i) => {
      const k = shown.length - 1 - i;
      return <Flag key={c} code={c} name={names?.[c]} size={size} className="absolute shadow-sm"
        style={{ transform: `rotate(${angles[k]}deg) translateX(${(k - (shown.length - 1) / 2) * (size === "xl" ? 6 : size === "lg" ? 4 : 2)}px)` }} />;
    })}
    {more > 0 && <span className="absolute -right-1 -bottom-1 rounded-full bg-foreground px-1 text-[10px] leading-4 font-medium text-background">+{more}</span>}
  </span>;
}
