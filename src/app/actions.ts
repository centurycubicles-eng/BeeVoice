"use server";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cancelBooking, confirmationText, getAppointment } from "@/lib/booking";
import { getAgent, listAgents, one, publish, run, saveDraft, tx } from "@/lib/db";
import { addDocument, addFaq } from "@/lib/knowledge";
import { insertAgent } from "@/lib/seed";
import { TEMPLATES } from "@/lib/templates";
import type { AgentConfig, Industry } from "@/lib/types";
import { CORNERS, FONTS, isHex } from "@/lib/brand";
import { brandOfAgent, guardManager, guardOwner, guardStaff } from "@/lib/auth";
import { getBrand } from "@/lib/workspace";
import { fetchPage } from "@/lib/website";
import { mayAddAgent } from "@/lib/billing";
import { langName, languagesOf, REGIONS } from "@/lib/languages";
import { samePhone } from "@/lib/phone";
import { deliver, queueMessage, whatsappReady } from "@/lib/whatsapp";

export type Result = { ok: boolean; message: string };
const HINDI_NAMES = /आरोग्य केयर क्लिनिक|नॉर्थलाइन होम्स|विद्या इंस्टीट्यूट/;
const fail = (e: unknown): Result => ({ ok: false, message: (e as Error).message });
/** The customer a record belongs to. Table names are fixed in this file, never taken from the browser. */
const ownerOf = async (table: "knowledge" | "leads" | "appointments" | "messages", id: number) =>
  (await one<{ b: number }>(`SELECT a.brand_id b FROM ${table} t JOIN agents a ON a.id = t.agent_id WHERE t.id = ?`, id))?.b;
const refresh = () => revalidatePath("/", "layout");

export async function createAgent(form: FormData) {
  const k = String(form.get("industry")) as Industry;
  if (!Object.hasOwn(TEMPLATES, k)) return;
  const brand = await getBrand(Number(form.get("brand")));
  await guardManager(brand?.id);
  if (!brand || brand.main) return;
  if (!(await mayAddAgent(brand.id))) redirect("/agents?limit=1");
  const id = await insertAgent(k, false);
  const draft = { ...(await getAgent(id))!.draft, businessName: brand.name };
  for (const f of ["welcomeEn", "welcomeHi"] as const) draft[f] = TEMPLATES[k].config[f].replace(f === "welcomeEn" ? TEMPLATES[k].config.businessName : HINDI_NAMES, brand.name);
  await run("UPDATE agents SET brand_id = ? WHERE id = ?", brand.id, id);
  await saveDraft(id, draft);
  refresh(); redirect(`/agents/${id}`);
}

function validate(c: AgentConfig) {
  if (!c.agentName.trim() || !c.businessName.trim()) return "Add a receptionist name and a business name.";
  if (!c.welcomeEn.trim() || (c.hindi && !c.welcomeHi.trim())) return "Add a welcome message for each language.";
  if (!/^\d\d:\d\d$/.test(c.openTime) || !/^\d\d:\d\d$/.test(c.closeTime) || c.openTime >= c.closeTime) return "Closing time must be after opening time.";
  if (!(c.slotMinutes >= 5 && c.slotMinutes <= 480)) return "Slot length must be between 5 and 480 minutes.";
  if (c.resources.some((r) => !r.name.trim())) return "Give every bookable person or place a name.";
  if (new Set(c.resources.map((r) => r.name)).size !== c.resources.length) return "Bookable names must be different from each other.";
  if (c.questions.some((q) => !q.label.trim() || !q.en.trim())) return "Every question needs a label and English wording.";
  for (const [n, v] of [["transfer", c.transferNumber], ["phone", c.phoneNumber]]) if (v && !/^\+\d{8,15}$/.test(v)) return `Write the ${n} number with its country code, like +911140000000.`;
  if (c.record && !(Number.isInteger(c.recordDays) && c.recordDays! >= 1 && c.recordDays! <= 365)) return "Keep recordings for between 1 and 365 days.";
  if (c.mainLang && !languagesOf(c).includes(c.mainLang)) return `Turn on ${langName(c.mainLang)}, or choose another first language.`;
  if (c.holidays.some((h) => !/^\d{4}-\d\d-\d\d$/.test(h))) return "Write holidays as YYYY-MM-DD.";
  return null;
}
export async function saveAgent(id: number, c: AgentConfig, andPublish: boolean): Promise<Result> {
  const user = await guardManager(await brandOfAgent(id)), before = await getAgent(id);
  // The dialled number decides which calls a receptionist receives, so only the owner may change it.
  if (before && user.role !== "owner") c = { ...c, phoneNumber: before.draft.phoneNumber };
  c = { ...c, record: !!c.record, languages: REGIONS.filter((r) => c.languages?.includes(r)), welcomes: Object.fromEntries(REGIONS.map((r) => [r, String(c.welcomes?.[r] ?? "").slice(0, 600)]).filter((x) => x[1].trim())) };
  const allAgents = await listAgents();
  const problem = validate(c) ?? (c.phoneNumber && allAgents.some((a) => a.id !== id && [a.draft, a.published].some((x) => x?.phoneNumber && samePhone(x.phoneNumber, c.phoneNumber))) ? "Another receptionist already uses this phone number." : null);
  if (problem) return { ok: false, message: problem };
  if (!before) return { ok: false, message: "This receptionist no longer exists." };
  await saveDraft(id, c);
  if (andPublish) await publish(id);
  refresh();
  return { ok: true, message: andPublish ? "Published. New calls use this version." : "Draft saved. Publish it to use it on calls." };
}
export async function restoreVersion(agentId: number, version: number) {
  const user = await guardManager(await brandOfAgent(agentId)), before = await getAgent(agentId);
  const v = await one<{ config: string }>("SELECT config FROM agent_versions WHERE agent_id = ? AND version = ?", agentId, version);
  if (v && before) await saveDraft(agentId, { ...JSON.parse(v.config), ...(user.role === "owner" ? {} : { phoneNumber: before.draft.phoneNumber }) });
  refresh();
}

export async function addKnowledge(agentId: number, _: Result | null, form: FormData): Promise<Result> {
  await guardManager(await brandOfAgent(agentId));
  const s = (k: string) => String(form.get(k) ?? "").trim();
  try {
    let message = "Added.";
    if (s("kind") === "faq") {
      if (!s("question") || !s("answer")) throw new Error("Add both a question and an answer.");
      await addFaq(agentId, s("question"), s("answer"), s("answerHi"));
    } else if (s("kind") === "website") {
      const p = await fetchPage(s("url"));
      const n = await addDocument(agentId, p.title, "website", p.url, p.text);
      message = `Imported “${p.title}” in ${n} ${n === 1 ? "section" : "sections"}.`;
    } else {
      const f = form.get("file") as File | null;
      if (!f?.size) throw new Error("Choose a file first.");
      if (f.size > 10_000_000) throw new Error("Files can be up to 10 MB.");
      const ext = f.name.split(".").pop()!.toLowerCase(), bytes = Buffer.from(await f.arrayBuffer());
      let text: string;
      if (ext === "pdf") { const { extractText } = await import("unpdf"); text = (await extractText(new Uint8Array(bytes), { mergePages: false })).text.join("\n\n"); }
      else if (ext === "docx") text = (await (await import("mammoth")).default.extractRawText({ buffer: bytes })).value;
      else if (["txt", "md", "csv"].includes(ext)) text = bytes.toString("utf8");
      else throw new Error("Use a PDF, DOCX, TXT, MD or CSV file.");
      const n = await addDocument(agentId, f.name, "file", f.name, text);
      message = `Added “${f.name}” in ${n} ${n === 1 ? "section" : "sections"}.`;
    }
    refresh();
    return { ok: true, message };
  } catch (e) { return fail(e); }
}
export async function deleteKnowledge(id: number) {
  await guardManager(await ownerOf("knowledge", id));
  await run("DELETE FROM knowledge WHERE id = ?", id); refresh();
}

export async function setLeadStatus(id: number, status: string) {
  await guardStaff(await ownerOf("leads", id));
  if (["new", "contacted", "won", "lost"].includes(status)) await run("UPDATE leads SET status = ? WHERE id = ?", status, id);
  refresh();
}
export async function cancelAppointment(id: number) {
  await guardStaff(await ownerOf("appointments", id));
  const a = await getAppointment(id);
  if (a && (await cancelBooking(id)) && !a.sample) {
    const ag = await getAgent(a.agent_id), c = ag?.published ?? ag?.draft;
    if (c) await queueMessage({ agentId: a.agent_id, callId: null, to: a.phone, body: confirmationText(c, a, "cancelled") });
  }
  refresh();
}
export async function retryMessage(id: number) {
  await guardStaff(await ownerOf("messages", id));
  if (whatsappReady() && (await one("SELECT 1 FROM messages WHERE id = ? AND status = 'failed'", id))) await deliver(id);
  refresh();
}
export async function clearSamples() {
  await guardOwner();
  await tx(async () => { for (const t of ["appointments", "leads", "messages", "calls"]) await run(`DELETE FROM ${t} WHERE sample = 1`); });
  refresh();
}

export async function openWorkspace(id: number) {
  await guardOwner();
  if (await getBrand(id)) (await cookies()).set("workspace", String(id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31_536_000 });
  refresh(); redirect("/");
}
export async function createBrand(_: Result | null, form: FormData): Promise<Result> {
  await guardOwner();
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { ok: false, message: "Enter the customer's name." };
  const id = (await run("INSERT INTO brands (name, color, login_code, updated_at) VALUES (?,?,?,?)", name, "#7a5cf0", crypto.randomBytes(6).toString("hex"), new Date().toISOString())).lastInsertRowid;
  refresh(); redirect(`/branding/${id}`);
}
function logoType(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(b.subarray(0, 4000).toString()) ? "image/svg+xml" : null;
}
export async function saveBrand(id: number, _: Result | null, form: FormData): Promise<Result> {
  const user = await guardManager(id);
  const s = (k: string) => String(form.get(k) ?? "").trim(), name = s("name").slice(0, 60), file = form.get("logo") as File | null;
  const before = await getBrand(id);
  if (!before) return { ok: false, message: "This customer no longer exists." };
  if (!name) return { ok: false, message: "Enter a name." };
  if (!isHex(s("color"))) return { ok: false, message: "Write the colour as six digits, like #0E8F7E." };
  if (!["light", "dark"].includes(s("theme")) || !Object.hasOwn(FONTS, s("font")) || !Object.hasOwn(CORNERS, s("corners"))) return { ok: false, message: "Choose a theme, font and corner style." };
  let logo: Buffer | null = null, type: string | null = null;
  if (file?.size) {
    if (file.size > 1_000_000) return { ok: false, message: "Logos can be up to 1 MB." };
    logo = Buffer.from(await file.arrayBuffer()); type = logoType(logo);
    if (!type) return { ok: false, message: "Use a PNG, JPG, WebP or SVG logo." };
  }
  await tx(async () => {
    await run("UPDATE brands SET name = ?, color = ?, theme = ?, font = ?, corners = ?, support = ?, powered = ?, updated_at = ? WHERE id = ?",
      name, s("color").toLowerCase(), s("theme"), s("font"), s("corners"), s("support").slice(0, 120), user.role === "owner" ? (form.get("powered") ? 1 : 0) : before.powered, new Date().toISOString(), id);
    if (logo) await run("UPDATE brands SET logo = ?, logo_type = ? WHERE id = ?", logo, type, id);
    else if (s("removeLogo")) await run("UPDATE brands SET logo = NULL, logo_type = NULL WHERE id = ?", id);
  });
  refresh();
  return { ok: true, message: "Branding saved." };
}
export async function deleteBrand(id: number) {
  await guardOwner();
  if ((await getBrand(id))?.main || (await one("SELECT 1 FROM users WHERE brand_id = ?", id)) || (await one("SELECT 1 FROM agents WHERE brand_id = ?", id))) return;
  await run("DELETE FROM brands WHERE id = ?", id);
  refresh(); redirect("/branding");
}
