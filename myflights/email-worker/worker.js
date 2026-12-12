/**
 * MyFlights e-mail import: a Cloudflare Email Worker. Cloudflare Email Routing hands it each e-mail sent to the
 * import address; it passes the raw message to MyFlights, signed, and rejects the e-mail when MyFlights refuses it
 * (so the sender gets a bounce instead of silence). It keeps nothing and logs no content.
 *
 * Settings (Worker variables and secrets; deploy.mjs sets them):
 *   WEBHOOK_URL             https://<MyFlights public address>/api/inbound/email
 *   WEBHOOK_SECRET          secret: the same value as MyFlights' INBOUND_EMAIL_SECRET (64+ hex characters)
 *   ACCESS_CLIENT_ID        secret, optional: a Cloudflare Access service token, when Access protects the address
 *   ACCESS_CLIENT_SECRET    secret, optional
 *
 * Signature (flights/inbound.ts checks it): hex HMAC-SHA256, key = WEBHOOK_SECRET as text, over
 *   "v1:<unix seconds>:<envelope from>:<envelope to>:<hex SHA-256 of the raw e-mail>"
 */
export const MAX_BYTES = 10 * 1024 * 1024;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function signedRequest(env, raw, from, to, now = Date.now()) {
  const ts = String(Math.floor(now / 1000));
  const digest = hex(await crypto.subtle.digest("SHA-256", raw));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v1:${ts}:${from}:${to}:${digest}`)));
  const headers = {
    "content-type": "message/rfc822",
    "x-myflights-timestamp": ts,
    "x-myflights-signature": sig,
    "x-myflights-envelope-from": from,
    "x-myflights-envelope-to": to,
  };
  if (env.ACCESS_CLIENT_ID && env.ACCESS_CLIENT_SECRET) {
    headers["cf-access-client-id"] = env.ACCESS_CLIENT_ID;
    headers["cf-access-client-secret"] = env.ACCESS_CLIENT_SECRET;
  }
  return { url: env.WEBHOOK_URL, init: { method: "POST", headers, body: raw, redirect: "manual" } };
}

export default {
  async email(message, env) {
    if (!env.WEBHOOK_URL || !env.WEBHOOK_SECRET) return message.setReject("MyFlights e-mail import is not set up.");
    if (message.rawSize > MAX_BYTES) return message.setReject("This e-mail is too large for MyFlights (10 MB at most).");
    const from = String(message.from || "").replace(/[\r\n:]/g, "");
    const to = String(message.to || "").replace(/[\r\n:]/g, "");
    const raw = await new Response(message.raw).arrayBuffer();
    const { url, init } = await signedRequest(env, raw, from, to);
    let status = 0;
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });
      status = res.status;
    } catch {
      status = 0;
    }
    if (status === 202) return;
    if (status === 403) return message.setReject("MyFlights doesn't accept flights from this address. Add it in MyFlights → Settings → Import from e-mail.");
    if (status === 413) return message.setReject("This e-mail is too large for MyFlights.");
    if (status === 400) return message.setReject("MyFlights couldn't read this e-mail.");
    // MyFlights unreachable or busy: a temporary failure, so the sender knows to try again later
    return message.setReject("MyFlights can't be reached right now. Please forward the e-mail again later.");
  },
};
