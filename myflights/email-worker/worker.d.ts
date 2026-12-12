/** Types for worker.js (a plain Cloudflare Worker module), for the tests that import it. */
export declare const MAX_BYTES: number;
export declare function signedRequest(
  env: { WEBHOOK_URL: string; WEBHOOK_SECRET: string; ACCESS_CLIENT_ID?: string; ACCESS_CLIENT_SECRET?: string },
  raw: ArrayBuffer | Uint8Array, from: string, to: string, now?: number,
): Promise<{ url: string; init: { method: "POST"; headers: Record<string, string>; body: ArrayBuffer | Uint8Array; redirect: "manual" } }>;
declare const worker: { email(message: unknown, env: Record<string, string>): Promise<void> };
export default worker;
