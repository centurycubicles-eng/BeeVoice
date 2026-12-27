"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { waitUntil } from "@vercel/functions";
import * as accounts from "@/lib/accounts";
import { clearSessionCookie, requireUser, sessionToken, startSession, guardManager } from "@/lib/auth";
import { emailReady, linkEmail, linksWork, mayRequestReset, sendEmail } from "@/lib/email";
import { setupAllowed } from "@/lib/setup";
import { workspace } from "@/lib/workspace";

export type Result = { ok: boolean; message: string; link?: string; name?: string; emailed?: string };
const fail = (e: unknown): Result => ({ ok: false, message: (e as Error).message });
const field = (f: FormData, k: string) => String(f.get(k) ?? "");
const twice = (f: FormData) => { if (field(f, "password") !== field(f, "again")) throw new Error("The two passwords don't match."); return field(f, "password"); };

export async function signIn(_: Result | null, f: FormData): Promise<Result> {
  try { await startSession(await accounts.checkPassword(field(f, "email"), field(f, "password"))); } catch (e) { return fail(e); }
  redirect("/");
}
export async function signOut() {
  const t = await sessionToken();
  if (t) await accounts.closeSession(t);
  await clearSessionCookie();
  redirect("/login");
}
export async function setUp(_: Result | null, f: FormData): Promise<Result> {
  try {
    if (!setupAllowed((await headers()).get("host"), field(f, "code"))) throw new Error("That setup code isn't right.");
    await startSession(await accounts.createFirstOwner(field(f, "name"), field(f, "email"), twice(f)));
  } catch (e) { return fail(e); }
  redirect("/");
}
export async function choosePassword(token: string, _: Result | null, f: FormData): Promise<Result> {
  try { await startSession(await accounts.useLink(token, twice(f))); } catch (e) { return fail(e); }
  redirect("/");
}
export async function changePassword(_: Result | null, f: FormData): Promise<Result> {
  const u = await requireUser();
  try { await accounts.changePassword(u.id, field(f, "current"), twice(f)); await startSession(u.id); } catch (e) { return fail(e); }
  return { ok: true, message: "Password changed. Your other devices are signed out." };
}
export async function signOutOthers() {
  await accounts.closeOtherSessions((await requireUser()).id, await sessionToken());
  revalidatePath("/account");
}
/** Tries to email a sign-in link while the person who asked is waiting. If it can't, they pass the link on themselves. */
async function share(kind: "invite" | "reset", id: number, token: string, life: string): Promise<Result> {
  const u = (await accounts.getUser(id))!, r = { ok: true, link: `/welcome/${token}`, name: u.name };
  if (!emailReady()) return { ...r, message: "Email isn't set up, so pass this on yourself." };
  if (!linksWork()) return { ...r, message: "It wasn't emailed, because BeeVoice isn't online yet and the link only opens on this computer." };
  const problem = await sendEmail(await linkEmail(kind, u, token, life), false);
  return problem ? { ...r, message: `It couldn't be emailed. ${problem} Pass it on yourself.` } : { ...r, message: "", emailed: u.email };
}
export async function forgotPassword(_: Result | null, f: FormData): Promise<Result> {
  const email = field(f, "email");
  if (!emailReady()) return { ok: false, message: "Email isn't set up here. Ask your manager for a new link." };
  try {
    const r = await accounts.selfLink(email, mayRequestReset);
    // Sent after the response so timing doesn't reveal whether this address has an account.
    if (r) waitUntil(linkEmail("reset", r.user, r.token, "1 hour").then((id) => sendEmail(id)).catch((e: Error) => console.error("Reset email:", e.message)));
  } catch (e) { console.error("Reset email:", (e as Error).message); }
  return { ok: true, message: "If that address has an account, a link is on its way. It works for 1 hour. Check your spam folder too." };
}
export async function addPerson(_: Result | null, f: FormData): Promise<Result> {
  const w = await workspace("manager");
  try {
    const r = await accounts.addUser(w.user, { name: field(f, "name"), email: field(f, "email"), role: field(f, "role"), brandId: w.all ? Number(f.get("brand")) : w.brand.id });
    revalidatePath("/team");
    return await share("invite", r.id, r.token, "7 days");
  } catch (e) { return fail(e); }
}
export async function personLink(id: number): Promise<Result> {
  const u = await requireUser();
  try { const token = await accounts.newLink(u, id); return await share((await accounts.getUser(id))!.active ? "reset" : "invite", id, token, "24 hours"); } catch (e) { return fail(e); }
}
export async function removePerson(id: number): Promise<void> {
  const t = await accounts.getUser(id);
  const u = t?.role === "owner" ? await requireUser() : await guardManager(t?.brand_id);
  await accounts.removeUser(u, id);
  revalidatePath("/team");
}
