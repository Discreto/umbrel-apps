/**
 * fetch() for Ollama, without Node's built-in five-minute wait for the first byte (undici's headersTimeout).
 * Ollama answers one request at a time: when another app (or the job feed) keeps it busy, a request waits in
 * its queue, and loading a different model, before any header comes back. That wait can be longer than five
 * minutes on a home server's CPU, and undici then fails with "fetch failed", which looked like "Ollama isn't
 * answering". Here only the caller's signal (its own timeout, or Stop) ends the request.
 * Plain node:http(s), no new dependency; redirects are refused like redirect: "error".
 */
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

export const longFetch = (async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
  // a form or binary body (the image search's photo upload, 1.5.11) is encoded the way fetch() would, with its content type
  if (init.body != null && typeof init.body !== "string") {
    const r = new Response(init.body), type = r.headers.get("content-type");
    const body = Buffer.from(await r.arrayBuffer());
    return send(input, init, body, type);
  }
  return send(input, init, init.body == null ? undefined : init.body, null);
}) as typeof fetch;

const send = (input: string | URL | Request, init: RequestInit, body: string | Buffer | undefined, type: string | null): Promise<Response> => new Promise((resolve, reject) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol !== "http:" && url.protocol !== "https:") { reject(new TypeError("Only http and https.")); return; }
  const signal = init.signal ?? undefined;
  if (signal?.aborted) { reject(signal.reason); return; }
  const headers: Record<string, string> = { ...(type ? { "content-type": type } : {}), ...(init.headers as Record<string, string> | undefined) };
  if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
  const req = (url.protocol === "https:" ? https : http).request(url, { method: init.method ?? "GET", headers }, (res) => {
    const status = res.statusCode ?? 502;
    if (status >= 300 && status < 400) { res.resume(); reject(new TypeError("Redirects are not followed.")); return; }
    const h = new Headers();
    for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") h.set(k, v);
    const stream = status === 204 || status === 304 ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>);
    resolve(new Response(stream, { status, headers: h }));
  });
  const onAbort = () => req.destroy(signal?.reason instanceof Error ? signal.reason : new Error("Aborted"));
  signal?.addEventListener("abort", onAbort, { once: true });
  req.on("close", () => signal?.removeEventListener("abort", onAbort));
  // an abort before the answer rejects with the signal's reason (a TimeoutError stays a TimeoutError)
  req.on("error", (e) => reject(signal?.aborted ? signal.reason : e));
  req.end(body);
});
