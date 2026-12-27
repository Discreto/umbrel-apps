/**
 * The shape (width ÷ height) of each item photo, learnt as the photos load in the grid and kept on this device, so the
 * justified rows (1.23.0) don't jump around on the next visit. Only photo ids and numbers are kept, nothing else.
 */
import { useSyncExternalStore } from "react";

const KEY = "mycollections.shapes", MAX = 4000;
let shapes = new Map<string, number>();
try { shapes = new Map(Object.entries(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>).filter(([, v]) => typeof v === "number" && v > 0 && v < 100)); } catch { /* start afresh */ }
let version = 0, saving: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const shapeOf = (photo: string | undefined) => (photo ? shapes.get(photo) : undefined);

/** Called by an image when it has loaded: its natural size. */
export function learnShape(photo: string, width: number, height: number) {
  if (!width || !height) return;
  const r = Math.round((width / height) * 1000) / 1000;
  if (shapes.get(photo) === r) return;
  shapes.delete(photo);
  shapes.set(photo, r);
  while (shapes.size > MAX) shapes.delete(shapes.keys().next().value!);
  version++;
  for (const l of listeners) l();
  clearTimeout(saving);
  saving = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(shapes))); } catch { /* not kept */ } }, 500);
}

/** Re-renders when a new shape is learnt. */
export const useShapes = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);

/**
 * Justified rows, like a photo gallery: each photo keeps its own shape (between 1:3 and 3:1), a row fills the width
 * at about `target` pixels high, and the last row is never taller than `target`.
 */
export function justify<T>(list: T[], ratioOf: (x: T) => number, width: number, target: number, gap: number) {
  const ratio = (x: T) => Math.min(3, Math.max(1 / 3, ratioOf(x) || 1));
  const rows: { items: { x: T; w: number }[]; h: number }[] = [];
  let row: T[] = [], sum = 0;
  const flush = (last: boolean) => {
    if (!row.length) return;
    const free = width - gap * (row.length - 1);
    const h = last ? Math.min(target, free / sum) : free / sum;
    rows.push({ h, items: row.map((x) => ({ x, w: ratio(x) * h })) });
    row = []; sum = 0;
  };
  for (const x of list) {
    row.push(x); sum += ratio(x);
    if (sum * target + gap * (row.length - 1) >= width) flush(false);
  }
  flush(true);
  return rows;
}
