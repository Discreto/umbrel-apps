/** Fetch wrapper for StreamScout's api/* routes (relative, so the app also works under a path prefix).
 *  401 "auth" means the session ended; "reauth" means the server wants the password again. */
export class ApiError extends Error { constructor(message: string, public status = 0, public code?: string) { super(message); } }

/** Set only by the standalone test page (scripts/test-page/backend.js): no account, demo data allowed. */
export const TEST_PAGE = (window as unknown as { STREAMSCOUT_TEST_PAGE?: boolean }).STREAMSCOUT_TEST_PAGE === true;

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? "GET", credentials: "same-origin", headers: { Accept: "application/json" } };
  if (opts.body !== undefined) { init.headers = { ...init.headers, "Content-Type": "application/json" }; init.body = JSON.stringify(opts.body); }
  let res: Response;
  try { res = await fetch(path, init); } catch { throw new ApiError("Can't reach the app right now. Check your connection and try again.", 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === "auth") window.dispatchEvent(new Event("auth-required"));
    const ref = data.requestId && res.status >= 500 ? ` (ref ${data.requestId})` : "";
    throw new ApiError((data.error || `Error ${res.status}`) + ref, res.status, data.code);
  }
  return data as T;
}

/** Links to other sites from TMDB data: https only. Our own paths stay as they are. */
export const safeHref = (u: string | null | undefined) => {
  if (!u) return undefined;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  try { const url = new URL(u); return url.protocol === "https:" ? url.toString() : undefined; } catch { return undefined; }
};
/** Images: our image proxy (/api/img) or, on the test page, image.tmdb.org over https. */
export const safeSrc = (u: string | null | undefined) => {
  if (!u) return undefined;
  if (u.startsWith("/api/img?")) return u.slice(1);
  try { const url = new URL(u); return url.protocol === "https:" && url.hostname === "image.tmdb.org" ? url.toString() : undefined; } catch { return undefined; }
};
