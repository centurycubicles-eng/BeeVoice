import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const dataDir = () => {
  const f = process.env.BEEVOICE_DB;
  return f && f !== ":memory:" ? path.dirname(path.resolve(f)) : f ? path.join(process.cwd(), ".tmp-tests") : path.join(process.cwd(), "data");
};
let key: Buffer | null = null;
/** Customers' connection keys are encrypted, so a copy of the database alone does not expose them. */
function secret() {
  if (key) return key;
  if (process.env.APP_SECRET) return (key = crypto.createHash("sha256").update(process.env.APP_SECRET).digest());
  if (process.env.BEEVOICE_DB === ":memory:") return (key = crypto.randomBytes(32));
  if (process.env.VERCEL) throw new Error("APP_SECRET must be set in Vercel Environment Variables.");
  const f = path.join(dataDir(), "secret.key");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  try { fs.writeFileSync(f, crypto.randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 }); } catch (e) { if ((e as { code?: string }).code !== "EEXIST") throw e; }
  return (key = Buffer.from(fs.readFileSync(f, "utf8").trim(), "hex"));
}
export function seal(v: unknown) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", secret(), iv), body = Buffer.concat([c.update(JSON.stringify(v), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function unseal<T>(s: string): T {
  const b = Buffer.from(s, "base64"), d = crypto.createDecipheriv("aes-256-gcm", secret(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) as T;
}
export const sameText = (a: string, b: string) => { const h = (x: string) => crypto.createHash("sha256").update(x).digest(); return !!a && !!b && crypto.timingSafeEqual(h(a), h(b)); };
/** The address other services use to reach BeeVoice. */
export const baseUrl = () => (process.env.PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3210")).replace(/\/$/, "");
