import crypto from "node:crypto";
import { promisify } from "node:util";
import { all, iso, one, run, tx } from "./db";
import { now } from "./time";

export type Role = "owner" | "manager" | "staff";
export type User = { id: number; name: string; email: string; role: Role; brand_id: number | null; active: number; last_login: string | null };
export const ROLES: Record<Role, { label: string; can: string }> = {
  owner: { label: "Owner", can: "Everything, for every customer" },
  manager: { label: "Manager", can: "Runs one customer: receptionists, branding, team and all calls" },
  staff: { label: "Staff", can: "Works with one customer's calls, leads and appointments" },
};
const COLS = "id, name, email, role, brand_id, password IS NOT NULL active, last_login";
const scrypt = promisify<string, Buffer, number, crypto.ScryptOptions, Buffer>(crypto.scrypt);
const COST = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const later = (ms: number) => new Date(+now() + ms).toISOString();
const HOUR = 3_600_000;
export const SESSION_DAYS = 14;

async function hash(password: string) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("base64")}:${(await scrypt(password.normalize("NFKC"), salt, 64, COST)).toString("base64")}`;
}
async function matches(password: string, stored: string) {
  const [salt, key] = stored.split(":").map((x) => Buffer.from(x, "base64"));
  return crypto.timingSafeEqual(await scrypt(password.normalize("NFKC"), salt, 64, COST), key);
}
export const passwordProblem = (p: string) => (p.length < 10 ? "Use at least 10 characters." : p.length > 200 ? "Use 200 characters or fewer." : new Set(p).size < 5 ? "Use a less repetitive password." : null);
export const cleanEmail = (e: string) => e.trim().toLowerCase();
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;

export const noUsersYet = async () => !(await one("SELECT 1 FROM users LIMIT 1"));
export const getUser = (id: number) => one<User>(`SELECT ${COLS} FROM users WHERE id = ?`, id);
export const listUsers = (brandId: number | null) => brandId === null
  ? all<User>(`SELECT ${COLS} FROM users ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, brand_id, role, LOWER(name)`)
  : all<User>(`SELECT ${COLS} FROM users WHERE brand_id = ? ORDER BY role, LOWER(name)`, brandId);

/** The first account. Only possible while there are no accounts at all. */
export async function createFirstOwner(name: string, email: string, password: string) {
  const problem = !name.trim() ? "Enter your name." : !emailOk(cleanEmail(email)) ? "Enter a valid email address." : passwordProblem(password);
  if (problem) throw new Error(problem);
  const h = await hash(password);
  return tx(async () => {
    if (!(await noUsersYet())) throw new Error("An owner account already exists. Sign in instead.");
    return (await run("INSERT INTO users (name, email, role, password, created_at) VALUES (?,?,'owner',?,?)", name.trim().slice(0, 80), cleanEmail(email), h, iso())).lastInsertRowid;
  });
}

/** Owners manage everyone. Managers manage only the people of their own customer, and never owners. */
export const canManage = (actor: User, target: Pick<User, "role" | "brand_id">) =>
  actor.role === "owner" || (actor.role === "manager" && target.role !== "owner" && target.brand_id !== null && target.brand_id === actor.brand_id);

export async function addUser(actor: User, u: { name: string; email: string; role: string; brandId: number | null }) {
  const role = (["owner", "manager", "staff"] as const).find((r) => r === u.role);
  if (!role) throw new Error("Choose a role.");
  const brandId = role === "owner" ? null : actor.role === "owner" ? u.brandId : actor.brand_id;
  if (role !== "owner" && !(await one("SELECT 1 FROM brands WHERE id = ? AND main = 0", brandId))) throw new Error("Choose a customer for this person.");
  if (!canManage(actor, { role, brand_id: brandId })) throw new Error("You can't add someone with this role.");
  const email = cleanEmail(u.email);
  if (!u.name.trim()) throw new Error("Enter a name.");
  if (!emailOk(email)) throw new Error("Enter a valid email address.");
  if (await one("SELECT 1 FROM users WHERE email = ?", email)) throw new Error("Someone already uses this email address.");
  const id = (await run("INSERT INTO users (name, email, role, brand_id, created_at) VALUES (?,?,?,?,?)", u.name.trim().slice(0, 80), email, role, brandId, iso())).lastInsertRowid;
  return { id, token: await makeLink(id, 7 * 24) };
}
async function makeLink(userId: number, hours: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  await run("INSERT INTO login_links (user_id, token, expires_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at", userId, sha(token), later(hours * HOUR));
  return token;
}
async function target(actor: User, id: number) {
  const t = await getUser(id);
  if (!t || !canManage(actor, t)) throw new Error("You can't manage this person.");
  return t;
}
/** A fresh link to choose a password. The old password keeps working until the link is used. */
export const newLink = async (actor: User, id: number) => makeLink((await target(actor, id)).id, 24);
/** For "Forgot your password?". Returns nothing when nobody uses this address, and the caller must not say so. */
export async function selfLink(rawEmail: string, allowed: (userId: number) => boolean | Promise<boolean>) {
  const u = await one<User>(`SELECT ${COLS} FROM users WHERE email = ?`, cleanEmail(rawEmail).slice(0, 200));
  return u && (await allowed(u.id)) ? { user: u, token: await makeLink(u.id, 1) } : null;
}
export async function removeUser(actor: User, id: number) {
  const t = await target(actor, id);
  if (t.id === actor.id) throw new Error("You can't remove yourself.");
  await run("DELETE FROM users WHERE id = ?", t.id); // sessions and links go with it
}
export const readLink = (token: string) => one<User>(`SELECT ${COLS} FROM users WHERE id = (SELECT user_id FROM login_links WHERE token = ? AND expires_at > ?)`, sha(token), iso());
export async function useLink(token: string, password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if (!(await readLink(token))) throw new Error("This link has expired or was already used. Ask for a new one.");
  const h = await hash(password);
  return tx(async () => {
    const u = await readLink(token);
    if (!u) throw new Error("This link has expired or was already used. Ask for a new one.");
    await run("UPDATE users SET password = ? WHERE id = ?", h, u.id);
    await run("DELETE FROM login_links WHERE user_id = ?", u.id);
    await run("DELETE FROM sessions WHERE user_id = ?", u.id);
    await run("DELETE FROM login_failures WHERE email = ?", u.email);
    return u.id;
  });
}

const DUMMY = `${Buffer.alloc(16).toString("base64")}:${Buffer.alloc(64).toString("base64")}`;
const BLOCKED = "Too many attempts. Wait 15 minutes and try again.";
export async function checkPassword(rawEmail: string, password: string): Promise<number> {
  const email = cleanEmail(rawEmail).slice(0, 200);
  await run("DELETE FROM login_failures WHERE at < ?", later(-0.25 * HOUR));
  // Counted before the slow check, so many guesses sent at once cannot slip through together.
  await tx(async () => {
    if ((await one<{ n: number }>("SELECT COUNT(*) n FROM login_failures WHERE email = ?", email))!.n >= 8) throw new Error(BLOCKED);
    await run("INSERT INTO login_failures (email, at) VALUES (?,?)", email, iso());
  });
  const u = await one<{ id: number; password: string | null }>("SELECT id, password FROM users WHERE email = ?", email);
  // Unknown emails do the same work, so response time does not reveal who has an account.
  const good = await matches(password.slice(0, 200), u?.password ?? DUMMY);
  if (!u?.password || !good) throw new Error("That email and password don't match.");
  await run("DELETE FROM login_failures WHERE email = ?", email);
  return u.id;
}
export async function changePassword(userId: number, current: string, next: string) {
  const u = (await getUser(userId))!, problem = passwordProblem(next);
  if (problem) throw new Error(problem);
  await checkPassword(u.email, current).catch((e: Error) => { throw new Error(e.message === BLOCKED ? BLOCKED : "Your current password isn't right."); });
  const h = await hash(next);
  await run("UPDATE users SET password = ? WHERE id = ?", h, userId);
  await run("DELETE FROM sessions WHERE user_id = ?", userId);
}

/** Only a fingerprint of each session is stored, so a copy of the database cannot be used to sign in. */
export async function openSession(userId: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  await run("DELETE FROM sessions WHERE expires_at < ?", iso());
  await run("INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)", sha(token), userId, later(SESSION_DAYS * 24 * HOUR));
  await run("UPDATE users SET last_login = ? WHERE id = ?", iso(), userId);
  return token;
}
export const sessionUser = (token: string) => one<User>(`SELECT ${COLS} FROM users WHERE id = (SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?)`, sha(token), iso());
export const closeSession = (token: string) => run("DELETE FROM sessions WHERE token = ?", sha(token));
export const closeOtherSessions = async (userId: number, token: string) => (await run("DELETE FROM sessions WHERE user_id = ? AND token != ?", userId, sha(token))).changes;
