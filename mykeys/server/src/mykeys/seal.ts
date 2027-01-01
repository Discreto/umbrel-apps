/**
 * How MyKeys and an app talk. Source: mykeys/server/src/mykeys; scripts/sync-ui-kit.mjs copies it to the apps.
 *
 * Each app has its own secret, HMAC-SHA256(MyKeys' client key, app id), which both sides compute in their own
 * exports.sh from the device seed. It is never sent: both directions are AES-256-GCM boxes under keys derived from
 * it, one per direction [A04-2, U-10]. So on the shared Docker network nobody else can read a box, ask for an app's
 * keys, or answer in MyKeys' place, and the answer is bound to its question (the question's nonce is authenticated).
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

export const APP_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** What goes in a question: what an app still has of its own is offered, so it can move. */
export interface Question { v: 1; at: number; nonce: string; offers: { service: string; key: string }[] }
/** taken: the offered keys the app can let go of. port: where MyKeys' page opens on this server (0 = unknown).
 *  home: which installation of MyKeys answers. */
export interface Answer { v: 1; keys: Record<string, string>; taken: string[]; port: number; home: string }

export type Direction = "question" | "answer";
export const secretFor = (clientKey: string, app: string): Buffer => createHmac("sha256", clientKey).update(app).digest();
const boxKey = (secret: Buffer, d: Direction) => Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), `mykeys:v1:${d}`, 32));
const aad = (app: string, d: Direction, nonce: string) => Buffer.from(JSON.stringify(["mykeys:v1", d, app, nonce]), "utf8");

/** base64(iv[12] | tag[16] | ciphertext) */
export function seal(secret: Buffer, app: string, d: Direction, nonce: string, body: Question | Answer): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", boxKey(secret, d), iv, { authTagLength: 16 });
  c.setAAD(aad(app, d, nonce));
  const ct = Buffer.concat([c.update(JSON.stringify(body), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
/** The parsed content. Throws when the box was made with another secret, for another app or nonce, or was changed. */
export function unseal(secret: Buffer, app: string, d: Direction, nonce: string, box: string): unknown {
  const raw = Buffer.from(box, "base64");
  if (raw.length < 29) throw new Error("box too short");
  const c = createDecipheriv("aes-256-gcm", boxKey(secret, d), raw.subarray(0, 12), { authTagLength: 16 });
  c.setAAD(aad(app, d, nonce));
  c.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([c.update(raw.subarray(28)), c.final()]).toString("utf8"));
}
