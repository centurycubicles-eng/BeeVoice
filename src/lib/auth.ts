import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { noUsersYet, openSession, SESSION_DAYS, sessionUser, type User } from "./accounts";
import { one } from "./db";

const COOKIE = "beevoice_session";
export const sessionToken = async () => (await cookies()).get(COOKIE)?.value ?? "";

/** Read once per request, straight from the database, so removing someone takes effect immediately. */
export const currentUser = cache(async (): Promise<User | null> => { const t = await sessionToken(); return (t && (await sessionUser(t))) || null; });
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect((await noUsersYet()) ? "/setup" : "/login");
  return u;
}
export async function startSession(userId: number) {
  const https = (await headers()).get("x-forwarded-proto")?.split(",")[0].trim() === "https";
  (await cookies()).set(COOKIE, await openSession(userId), { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: SESSION_DAYS * 86_400 });
}
export const clearSessionCookie = async () => { (await cookies()).delete(COOKIE); };

export const canSee = (u: User, brandId: number | null | undefined) => u.role === "owner" || (brandId != null && u.brand_id === brandId);
export const brandOfAgent = async (agentId: number) => (await one<{ b: number }>("SELECT brand_id b FROM agents WHERE id = ?", agentId))?.b;

/** Guards for server actions. Every action must call one: the browser can send any id it likes. */
export async function guardOwner() { const u = await requireUser(); if (u.role !== "owner") notFound(); return u; }
export async function guardManager(brandId: number | null | undefined) { const u = await requireUser(); if (u.role === "staff" || !canSee(u, brandId)) notFound(); return u; }
export async function guardStaff(brandId: number | null | undefined) { const u = await requireUser(); if (!canSee(u, brandId)) notFound(); return u; }
