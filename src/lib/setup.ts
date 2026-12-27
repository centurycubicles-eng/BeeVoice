import crypto from "node:crypto";
export const isLocalHost = (host: string | null) => ["localhost", "127.0.0.1", "[::1]"].includes((host ?? "").replace(/:\d+$/, ""));
/** Stops a stranger from claiming a freshly deployed server before its owner does. */
export function setupAllowed(host: string | null, code: string) {
  const want = process.env.SETUP_CODE;
  if (!want) return isLocalHost(host);
  const h = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(h(want), h(code));
}
