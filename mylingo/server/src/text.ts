/** Checked and tidied texts: what people send (zod) and what the AI answers (untrusted) [A05-4, L-01]. */
import { z } from "zod";

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** One line typed by a person: no line breaks or control characters. */
export const oneLine = (max: number) => z.string().max(max).refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "Use one line of plain text.").transform((s) => s.trim());
export const manyLines = (max: number) => z.string().max(max).refine((s) => !CONTROL.test(s), "Use plain text only.").transform((s) => s.replace(/\r\n?/g, "\n").trim());

/** A text from the AI: a string without control characters, on one line unless `lines`, at most `max` characters. */
export function clean(v: unknown, max: number, lines = false): string {
  if (typeof v !== "string") return "";
  const s = v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ");
  return (lines ? s.replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ")).trim().slice(0, max);
}
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
