/** One GET to a fixed service (map tiles, photos): redirects refused, a time limit, and never more than `max` bytes
 *  read [A01-4, A06-3]. Callers build the address themselves from a host written in this app. */
import { HttpError } from "./security/http.js";

export type FetchBytes = (url: string, init: { headers: Record<string, string>; redirect: "error"; signal: AbortSignal }, max: number) => Promise<{ status: number; body: Buffer; retryAfter?: number }>;

export const fetchBytes: FetchBytes = async (url, init, max) => {
  const r = await fetch(url, init);
  const reader = r.body?.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  if (reader) for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new HttpError(502, "answer_too_large", "The answer from the other service was too large."); }
    chunks.push(value);
  }
  const wait = Number(r.headers.get("retry-after"));
  return { status: r.status, body: Buffer.concat(chunks), ...(wait > 0 ? { retryAfter: wait } : {}) };
};

/** Who is asking, as the map and photo services want it: the app and its public source, nothing about its owner. */
export const USER_AGENT = "MyTrips/2 (self-hosted Umbrel app; https://github.com/Discreto/umbrel-apps)";
