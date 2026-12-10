/**
 * Who is calling. Each app has its own token, "<app id>.<hex>", where hex = HMAC-SHA256(key = CLIENT_KEY,
 * message = app id). On Umbrel both sides compute it in their own exports.sh from the device seed
 * (derive_entropy), so nothing is shared by hand, a new app joins with two lines in its package, and one app's
 * token can't be used to appear as another app. The shared Docker network is untrusted [U-10]: without a valid
 * token nothing reaches Ollama through here.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const APP_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function tokenFor(clientKey: string, app: string): string {
  if (!APP_ID_RE.test(app)) throw new Error("An app id is 1 to 40 lowercase letters, digits or dashes.");
  return `${app}.${createHmac("sha256", clientKey).update(app).digest("hex")}`;
}

/** The app id when the Authorization header carries a valid token, otherwise null. Constant-time compare. */
export function appFromAuth(clientKey: string, header: string | undefined): string | null {
  if (!header || header.length > 200) return null;
  const m = /^Bearer ([a-z0-9][a-z0-9-]{0,39})\.([0-9a-f]{64})$/.exec(header.trim());
  if (!m) return null;
  const app = m[1]!, given = Buffer.from(m[2]!, "hex");
  const want = createHmac("sha256", clientKey).update(app).digest();
  return given.length === want.length && timingSafeEqual(given, want) ? app : null;
}
