export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
  ) {
    super(message);
  }
}

type ReauthHandler = () => Promise<boolean>;
let reauthHandler: ReauthHandler | null = null;
let onSignedOut: (() => void) | null = null;

export function setReauthHandler(h: ReauthHandler | null) {
  reauthHandler = h;
}
export function setSignedOutHandler(h: (() => void) | null) {
  onSignedOut = h;
}

async function raw(method: string, url: string, body?: unknown, extra?: { headers?: Record<string, string>; rawBody?: BodyInit }): Promise<Response> {
  const headers: Record<string, string> = { ...(extra?.headers ?? {}) };
  let payload: BodyInit | undefined = extra?.rawBody;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  // the connection itself failed (offline, a tunnel hiccup, a phone waking up): a clear message instead of "Failed to fetch"
  try { return await fetch(url, { method, headers, body: payload, credentials: "same-origin" }); }
  catch { throw new ApiError(0, "offline", "Can't reach the app right now. Check your connection and try again."); }
}

async function toError(res: Response): Promise<ApiError> {
  let data: { error?: string; message?: string; requestId?: string } = {};
  try {
    data = await res.json();
  } catch {
    // not JSON
  }
  return new ApiError(res.status, data.error ?? "error", data.message ?? `Request failed (${res.status}).`, data.requestId);
}

/** Calls the API; on 401 "reauth" asks for the password once and retries. */
export async function request(method: string, url: string, body?: unknown, extra?: { headers?: Record<string, string>; rawBody?: BodyInit }): Promise<Response> {
  let res = await raw(method, url, body, extra);
  if (res.status === 401) {
    const err = await toError(res.clone());
    if (err.code === "reauth" && reauthHandler) {
      if (await reauthHandler()) res = await raw(method, url, body, extra);
      else throw new ApiError(401, "reauth_cancelled", "Cancelled.");
    } else if (err.code === "unauthenticated") {
      onSignedOut?.();
    }
  }
  if (!res.ok) throw await toError(res);
  return res;
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await request(method, url, body);
  return (await res.json()) as T;
}

export async function download(url: string, fallbackName: string): Promise<void> {
  const res = await request("GET", url);
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** Adds a CV to your CV list. */
export async function uploadCv(file: File, label: string): Promise<{ id: string; truncated: boolean }> {
  const res = await request("POST", "/api/candidates", undefined, {
    rawBody: file,
    headers: {
      "content-type": "application/octet-stream",
      "x-file-name": encodeURIComponent(file.name),
      "x-candidate-label": encodeURIComponent(label),
    },
  });
  return res.json();
}

/** A job description / requirements file: its text, and its bullet points as suggested criteria. */
export async function uploadRequirements(jobId: string, file: File): Promise<{ text: string; truncated: boolean; suggestions: { text: string; weight: number; mustHave: boolean }[] }> {
  const res = await request("POST", `/api/jobs/${jobId}/requirements-file`, undefined, { rawBody: file, headers: { "content-type": "application/octet-stream" } });
  return res.json();
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.requestId ? `${err.message} (ref ${err.requestId})` : err.message;
  return "Something went wrong. Check your connection and try again.";
}
