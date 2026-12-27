"use server";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { brandOfAgent, guardManager, guardOwner, guardStaff } from "@/lib/auth";
import * as bill from "@/lib/billing";
import { getCall, handBack, staffSay, staffTransfer, takeOver } from "@/lib/calls";
import { one, run, tx } from "@/lib/db";
import * as mail from "@/lib/email";
import { removeRecording } from "@/lib/recordings";
import * as sync from "@/lib/sync";
import { today } from "@/lib/time";
import { getBrand } from "@/lib/workspace";
import { checkPublic } from "@/lib/website";
import type { Result } from "./actions";

const refresh = () => revalidatePath("/", "layout");
const text = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
/** Runs a step and turns a problem into a message for the screen. */
async function attempt(message: string, f: () => unknown): Promise<Result> {
  try { await f(); } catch (e) { refresh(); return { ok: false, message: (e as Error).message }; }
  refresh(); return { ok: true, message };
}
const callBrand = async (id: number) => { const c = await getCall(id); return c ? brandOfAgent(c.agent_id) : undefined; };

// ---- live calls and recordings ----
export async function liveAction(id: number, what: "take" | "back" | "phone" | "say", words = ""): Promise<Result> {
  const user = await guardStaff(await callBrand(id));
  return attempt("", async () => {
    if (what === "take") await takeOver(id, user);
    else if (what === "back") await handBack(id, user.name);
    else if (what === "phone") await staffTransfer(id, user.name);
    else if (what === "say") { const t = String(words).trim().slice(0, 600); if (t) await staffSay(id, user.id, t); }
  });
}
export async function deleteRecording(id: number) { await guardManager(await callBrand(id)); await removeRecording(id); refresh(); }

// ---- connections ----
export async function saveCalendars(brandId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardManager(brandId);
  return attempt("Calendars saved.", async () => {
    const g = await sync.linkData(brandId, "google");
    if (!g) throw new Error("Connect Google Calendar first.");
    const calendars: Record<string, string> = {};
    for (const [k, v] of form) if (k.startsWith("cal:") && String(v).trim() && (await brandOfAgent(Number(k.slice(4).split(":")[0]))) === brandId) calendars[k.slice(4)] = String(v).trim().slice(0, 200);
    await sync.saveLink(brandId, "google", { ...g, calendars });
    await sync.refreshBusy(brandId);
    const e = (await sync.getLinks(brandId)).find((l) => l.kind === "google")?.error;
    if (e) throw new Error(e);
  });
}
export async function saveHubspot(brandId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardManager(brandId);
  return attempt("HubSpot connected.", async () => {
    const token = text(form, "token");
    if (!token) throw new Error("Paste the access token from HubSpot.");
    await sync.checkHubspot(token).catch((e: Error) => { throw new Error(/ 40[13]/.test(e.message) ? "HubSpot didn't accept this token. Check that it can read and write contacts." : e.message); });
    await sync.saveLink(brandId, "hubspot", { token });
  });
}
export async function saveWebhook(brandId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardManager(brandId);
  return attempt("Connected. Your address received a test message.", async () => {
    let url: URL;
    try { url = new URL(text(form, "url", 500)); } catch { throw new Error("Enter a full address that starts with https://"); }
    if (url.protocol !== "https:") throw new Error("Enter a full address that starts with https://");
    await checkPublic(url);
    const before = await sync.linkData(brandId, "webhook");
    await sync.saveLink(brandId, "webhook", { url: url.href, secret: before?.secret ?? crypto.randomBytes(24).toString("hex") });
    await sync.sendWebhook(brandId, "test", 0).catch(async (e: Error) => {
      if (before) await sync.saveLink(brandId, "webhook", before);
      else await run("DELETE FROM links WHERE brand_id = ? AND kind = 'webhook'", brandId);
      throw new Error(`The test message didn't get through. ${e.message}`);
    });
  });
}
export async function disconnect(brandId: number, kind: sync.Kind) { await guardManager(brandId); if (["google", "hubspot", "webhook"].includes(kind)) await sync.removeLink(brandId, kind); refresh(); }
export async function retrySync(brandId: number, kind: sync.Kind) { await guardManager(brandId); await sync.retryFailed(brandId, kind); await sync.runJobs(); refresh(); }

// ---- billing ----
const paise = (v: string) => (/^\d{1,7}(\.\d{1,2})?$/.test(v.replace(/[,₹\s]/g, "")) ? Math.round(Number(v.replace(/[,₹\s]/g, "")) * 100) : NaN);
export async function savePlan(id: number, _: Result | null, form: FormData): Promise<Result> {
  await guardOwner();
  return attempt("Plan saved.", async () => {
    const name = text(form, "name", 40), price = paise(text(form, "price")), extra = paise(text(form, "extra") || "0"), minutes = Number(text(form, "minutes")), agents = Number(text(form, "agents"));
    if (!name) throw new Error("Give the plan a name.");
    if (!Number.isInteger(price) || !Number.isInteger(extra)) throw new Error("Write prices in rupees, like 4999 or 2.50.");
    if (!Number.isInteger(minutes) || minutes < 0 || !Number.isInteger(agents) || agents < 1) throw new Error("Write minutes and receptionists as whole numbers.");
    const used = await one("SELECT 1 FROM subscriptions WHERE (plan_id = ? OR next_plan_id = ?) AND status = 'active'", id, id);
    await tx(async () => {
      if (id && !used) await run("UPDATE plans SET name = ?, price = ?, minutes = ?, extra = ?, agents = ? WHERE id = ?", name, price, minutes, extra, agents, id);
      else { if (id) await run("UPDATE plans SET archived = 1 WHERE id = ?", id); await run("INSERT INTO plans (name, price, minutes, extra, agents) VALUES (?,?,?,?,?)", name, price, minutes, extra, agents); }
    });
  });
}
export async function archivePlan(id: number) { await guardOwner(); await run("UPDATE plans SET archived = 1 WHERE id = ?", id); refresh(); }
export async function setPlan(brandId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardOwner();
  const b = await getBrand(brandId);
  if (!b || b.main) return { ok: false, message: "Choose a customer." };
  return attempt("Plan saved.", () => bill.choosePlan(brandId, Number(form.get("plan")), form.get("limit") === "stop"));
}
export async function endPlan(brandId: number, yes: boolean) { await guardOwner(); await bill.cancelPlan(brandId, yes === true); refresh(); }
function party(form: FormData): bill.Party {
  const p = { name: text(form, "name", 100), address: text(form, "address", 300), state: text(form, "state", 40), gstin: text(form, "gstin", 15).toUpperCase(), email: text(form, "email", 120) };
  if (p.gstin && !bill.GSTIN.test(p.gstin)) throw new Error("That GST number isn't in the right format. It has 15 letters and digits.");
  if (p.email && !/^\S+@\S+\.\S+$/.test(p.email)) throw new Error("Check the email address.");
  return p;
}
export async function saveSeller(_: Result | null, form: FormData): Promise<Result> {
  await guardOwner();
  return attempt("Saved. New invoices use these details.", async () => { const p = party(form); if (!p.name || !p.address) throw new Error("Add your business name and address."); await run("INSERT INTO settings (key, value) VALUES ('seller', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(p)); });
}
export async function saveBuyer(brandId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardManager(brandId);
  return attempt("Saved. New invoices use these details.", () => run("UPDATE brands SET billing = ? WHERE id = ?", JSON.stringify(party(form)), brandId));
}
export async function payInvoice(id: number, _: Result | null): Promise<Result> {
  await guardManager((await bill.getInvoice(id))?.brand_id);
  let url: string;
  try { url = await bill.payUrl(id); } catch (e) { return { ok: false, message: (e as Error).message }; }
  redirect(url);
}
export async function settleInvoice(id: number, what: "paid" | "void", _: Result | null, form: FormData): Promise<Result> {
  await guardOwner();
  return attempt(what === "paid" ? "Marked as paid." : "Invoice cancelled.", async () => { if (what === "void") await bill.voidInvoice(id); else if (what === "paid") await bill.settleByHand(id, text(form, "reference", 120)); });
}

// ---- email ----
const needEmail = () => { if (!mail.emailReady()) throw new Error("Email isn't set up yet. See Settings."); };
const must = async (id: number) => { const problem = await mail.sendEmail(id, false); if (problem) throw new Error(problem); };
export async function emailInvoice(id: number, _: Result | null): Promise<Result> {
  await guardOwner();
  const v = await bill.getInvoice(id);
  if (!v || v.status === "void") return { ok: false, message: "This invoice was cancelled." };
  const to = await mail.billingEmail(v);
  return attempt(`Emailed to ${to}.`, async () => { needEmail(); await must(await mail.invoiceEmail(v, v.status === "paid" ? "receipt" : v.due_on < today() ? "reminder" : "invoice")); });
}
export async function setAutoInvoices(on: boolean) { await guardOwner(); await run("INSERT INTO settings (key, value) VALUES ('email_invoices', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", on === true ? "1" : "0"); refresh(); }
export async function sendTestEmail(_: Result | null): Promise<Result> { const u = await guardOwner(); return attempt(`Sent to ${u.email}.`, async () => { needEmail(); await must(await mail.testEmail(u)); }); }
export async function resendEmail(id: number) { await guardOwner(); if (mail.emailReady()) await mail.retryEmail(id); refresh(); }
