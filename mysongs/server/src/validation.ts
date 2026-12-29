import type { Request } from "express";
import { z } from "zod";
import { HttpError, notFound } from "./security/http.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A malformed id is treated like an unknown one: 404. */
export function idParam(req: Request, name: string): string {
  const v = req.params[name];
  if (typeof v !== "string" || !UUID.test(v)) throw notFound();
  return v;
}

export const MAX_PAGE = 100;

export function pagination(req: Request): { limit: number; offset: number } {
  const parsed = z
    .object({
      limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(50),
      offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    })
    .safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "bad_request", `limit must be 1-${MAX_PAGE} and offset 0 or more.`);
  return parsed.data;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const msg = r.error.issues
      .slice(0, 3)
      .map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message)
      .join("; ");
    throw new HttpError(400, "bad_request", "Please check the input. " + msg);
  }
  return r.data;
}
