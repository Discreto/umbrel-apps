/** Small typed fetch wrapper for the /api routes. Amounts are integer cents in both directions. */
export class ApiError extends Error { constructor(message: string, public status = 0) { super(message); } }
/** The server wants the password again before a destructive action (CLAUDE.md A06-4). */
export class ReauthError extends ApiError {}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const req: RequestInit = { ...rest };
  if (json !== undefined) {
    req.body = JSON.stringify(json);
    req.headers = { "Content-Type": "application/json", ...(rest.headers || {}) };
  }
  let res: Response;
  // the connection itself failed (offline, a tunnel hiccup, a phone waking up): a clear message instead of "Failed to fetch"
  try { res = await fetch(`/api${path}`, req); } catch { throw new ApiError("Can't reach the app right now. Check your connection and try again.", 0); }
  if (!res.ok) {
    let data: { detail?: string; signIn?: boolean; reauth?: boolean } = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    const msg = data.detail || res.statusText;
    if (res.status === 401 && data.signIn) window.dispatchEvent(new Event("auth-required")); // session ended: show the sign-in screen
    if (res.status === 403 && data.reauth) throw new ReauthError(msg, 403);
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

export const qs = (o: Record<string, string | number | undefined | null | false>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== "").map(([k, v]) => [k, String(v)])).toString();
