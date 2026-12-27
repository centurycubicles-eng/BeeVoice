import crypto from "node:crypto";
import nodemailer from "nodemailer";
import type { Invoice, Party } from "./billing";
import { razorpayReady, rupees } from "./billing";
import { brandVars, type Brand } from "./brand";
import { all, iso, one, run } from "./db";
import { baseUrl, seal, unseal } from "./secrets";
import { isLocalHost } from "./setup";
import { now, today } from "./time";

export type EmailKind = "invite" | "reset" | "invoice" | "reminder" | "receipt" | "test";
export type EmailRow = { id: number; kind: EmailKind; to_addr: string; subject: string; ref_id: number; status: "waiting" | "sending" | "sent" | "failed"; error: string; created_at: string; sent_at: string | null };
type Content = { from: string; replyTo?: string; html: string; text: string };

const env = () => ({ host: process.env.SMTP_HOST?.trim() ?? "", port: Number(process.env.SMTP_PORT || 587), user: process.env.SMTP_USER ?? "", pass: process.env.SMTP_PASSWORD ?? "", from: process.env.EMAIL_FROM?.trim() ?? "" });
export const isEmail = (e: string) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(e) && e.length <= 200;
export const emailReady = () => { const e = env(); return !!e.host && isEmail(e.from); };
/** Links in email to other people only work once BeeVoice has a public address. */
export const linksWork = () => !!process.env.PUBLIC_URL || !!process.env.VERCEL_PROJECT_PRODUCTION_URL;

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
type Look = Pick<Brand, "name" | "color" | "theme" | "corners" | "main" | "powered" | "support">;
const brand = async (id: number | null) => (id ? await one<Look>("SELECT name, color, theme, corners, main, powered, support FROM brands WHERE id = ?", id) : undefined) ?? (await one<Look>("SELECT name, color, theme, corners, main, powered, support FROM brands WHERE main = 1"))!;

type Letter = { title: string; lines: string[]; table?: string; rows?: string[]; button?: { label: string; url: string }; after?: string[] };
/** Plain tables and inline styles, because many mail programs ignore everything else. */
function write(b: Look, l: Letter) {
  const v = brandVars(b), p = (t: string) => `<p style="margin:0 0 14px;white-space:pre-line">${esc(t)}</p>`, foot = [b.support && `Need help? ${b.support}`, !b.main && b.powered ? "Powered by BeeVoice" : ""].filter(Boolean) as string[];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(l.title)}</title></head><body style="margin:0;background:#f4f4f6"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;font:16px/1.55 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1b1a20"><tr><td style="padding:32px">
<p style="margin:0 0 26px;font-weight:600">${esc(b.name)}</p><h1 style="margin:0 0 14px;font-size:24px;line-height:1.25">${esc(l.title)}</h1>${l.lines.map(p).join("")}${l.table ?? ""}
${l.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td style="background:${v["--brand"]};border-radius:10px"><a href="${esc(l.button.url)}" style="display:inline-block;padding:13px 24px;color:${v["--on-brand"]};font-weight:600;text-decoration:none">${esc(l.button.label)}</a></td></tr></table><p style="margin:0 0 14px;font-size:13px;color:#66636f;word-break:break-all">If the button doesn't work, copy this address: ${esc(l.button.url)}</p>` : ""}${(l.after ?? []).map(p).join("")}
${foot.length ? `<p style="margin:26px 0 0;padding-top:16px;border-top:1px solid #e6e5ea;font-size:13px;color:#66636f">${foot.map(esc).join("<br>")}</p>` : ""}</td></tr></table></td></tr></table></body></html>`;
  const text = [b.name, l.title, ...l.lines, ...(l.rows ? [l.rows.join("\n")] : []), ...(l.button ? [`${l.button.label}: ${l.button.url}`] : []), ...(l.after ?? []), ...foot].join("\n\n");
  return { html, text };
}

async function queue(o: { kind: EmailKind; brandId: number | null; to: string; subject: string; refId: number; from: string; replyTo?: string; letter: Letter }) {
  const to = o.to.trim();
  if (!isEmail(to)) throw new Error("Check the email address.");
  const { html, text } = write(await brand(o.brandId), o.letter), body: Content = { from: o.from, replyTo: o.replyTo && isEmail(o.replyTo) ? o.replyTo : undefined, html, text };
  // Sealed while waiting and wiped once sent, because it can hold a sign-in link.
  return (await run("INSERT INTO emails (brand_id, kind, to_addr, subject, body, ref_id, next_at, created_at) VALUES (?,?,?,?,?,?,?,?)", o.brandId, o.kind, to, o.subject.replace(/[\r\n]+/g, " ").slice(0, 200), seal(body), o.refId, iso(), iso())).lastInsertRowid;
}

function transport() {
  const e = env();
  return nodemailer.createTransport({ host: e.host, port: e.port, secure: e.port === 465, requireTLS: e.port !== 465 && !isLocalHost(e.host), auth: e.user ? { user: e.user, pass: e.pass } : undefined, connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 15_000 });
}
function explain(e: Error & { code?: string; responseCode?: number; command?: string }) {
  if (e.command === "RCPT TO" && (e.responseCode ?? 0) >= 500) return "That address was refused. Check it for mistakes.";
  if (e.code === "EAUTH") return "The mail service didn't accept the user name or password.";
  if (["ESOCKET", "ECONNECTION", "ETIMEDOUT", "EDNS", "ECONNREFUSED", "ENOTFOUND"].includes(e.code ?? "")) return "The mail service couldn't be reached.";
  if (e.code === "ETLS") return "The mail service didn't offer a secure connection.";
  return `The mail service refused it (${e.message.slice(0, 200)}).`;
}
const WAITS = [1, 5, 20, 60, 240]; // minutes
/** Sends one waiting email. Safe to call from the pages and the background clock together: only one of them can claim it. */
export async function sendEmail(id: number, retry = true): Promise<string> {
  const m = await one<EmailRow & { body: string; tries: number }>("UPDATE emails SET status = 'sending', tries = tries + 1 WHERE id = ? AND status = 'waiting' RETURNING *", id);
  if (!m) return "";
  const t = transport();
  try {
    const c = unseal<Content>(m.body);
    // The same Message-ID on every try lets mail programs drop a repeat.
    await t.sendMail({ from: { name: c.from, address: env().from }, to: m.to_addr, replyTo: c.replyTo, subject: m.subject, html: c.html, text: c.text, messageId: `<${crypto.createHash("sha256").update(`${m.id}:${m.created_at}:${m.to_addr}`).digest("hex").slice(0, 32)}@${env().from.split("@")[1]}>`, headers: { "Auto-Submitted": "auto-generated" } });
    await run("UPDATE emails SET status = 'sent', body = '', error = '', sent_at = ? WHERE id = ?", iso(), id);
    return "";
  } catch (e) {
    const err = e as Error & { responseCode?: number }, why = explain(err), again = retry && m.tries <= WAITS.length && !((err.responseCode ?? 0) >= 500);
    await run(`UPDATE emails SET status = ?, error = ?, next_at = ? ${again || !["invite", "reset"].includes(m.kind) ? "" : ", body = ''"} WHERE id = ?`, again ? "waiting" : "failed", why, new Date(+now() + (WAITS[m.tries - 1] ?? 0) * 60_000).toISOString(), id);
    return why;
  } finally { t.close(); }
}
let running = false;
export async function runEmails() {
  if (running || !emailReady()) return;
  running = true;
  try {
    // A sign-in link that has waited past its life is no use to anyone.
    await run("UPDATE emails SET status = 'failed', body = '', error = 'The link expired before this could be sent.' WHERE status = 'waiting' AND kind = 'reset' AND created_at < ?", new Date(+now() - 3_600_000).toISOString());
    for (const m of await all<{ id: number }>("SELECT id FROM emails WHERE status = 'waiting' AND next_at <= ? ORDER BY id LIMIT 20", iso())) await sendEmail(m.id);
    await run("DELETE FROM emails WHERE status IN ('sent','failed') AND created_at < ?", new Date(+now() - 90 * 86_400_000).toISOString());
  } finally { running = false; }
}
export const resumeEmails = () => run("UPDATE emails SET status = 'waiting' WHERE status = 'sending'");
export const recentEmails = () => all<EmailRow>("SELECT id, kind, to_addr, subject, ref_id, status, error, created_at, sent_at FROM emails ORDER BY id DESC LIMIT 20");
export const recentFor = (invoiceId: number) => one<EmailRow>("SELECT * FROM emails WHERE ref_id = ? AND kind IN ('invoice','reminder','receipt') ORDER BY id DESC LIMIT 1", invoiceId);
/** Sends a failed invoice email again. Sign-in links are not kept, so those need a new link instead. */
export async function retryEmail(id: number) { if ((await run("UPDATE emails SET status = 'waiting', tries = 0 WHERE id = ? AND status = 'failed' AND body <> ''", id)).changes) await sendEmail(id, false); }
export const mayRetry = (m: EmailRow) => m.status === "failed" && !["invite", "reset"].includes(m.kind);

// ---- sign-in links ----
type Person = { id: number; name: string; email: string; brand_id: number | null };
export async function linkEmail(kind: "invite" | "reset", u: Person, token: string, life: string) {
  // An older link stops working when a new one is made, so an older email must not go out.
  await run("UPDATE emails SET status = 'failed', body = '', error = 'Replaced by a newer link.' WHERE ref_id = ? AND kind IN ('invite','reset') AND status = 'waiting'", u.id);
  const b = await brand(u.brand_id), url = `${baseUrl()}/welcome/${token}`, hello = `Hello ${u.name},`;
  return queue({ kind, brandId: u.brand_id, to: u.email, refId: u.id, from: b.name, subject: kind === "invite" ? `Join ${b.name}` : `Choose a new password for ${b.name}`, letter: kind === "invite"
    ? { title: `You've been invited to ${b.name}`, lines: [hello, "You can now sign in to see calls, leads and appointments. Choose a password to get started."], button: { label: "Choose a password", url }, after: [`This link works once, for ${life}. If you weren't expecting this, you can ignore it.`] }
    : { title: "Choose a new password", lines: [hello, `Use this link to choose a new password for ${b.name}.`], button: { label: "Choose a new password", url }, after: [`This link works once, for ${life}. If you didn't ask for it, ignore this email. Your current password still works.`] } });
}
/** At most three requests an hour for one person, and thirty for everyone, so nobody can use this to flood inboxes. */
export async function mayRequestReset(userId: number) {
  const since = new Date(+now() - 3_600_000).toISOString();
  const n = async (w: string, ...a: unknown[]) => (await one<{ n: number }>(`SELECT COUNT(*) n FROM emails WHERE kind = 'reset' AND created_at > ? ${w}`, since, ...a))!.n;
  return (await n("AND ref_id = ?", userId)) < 3 && (await n("")) < 30;
}

// ---- invoices ----
export const autoInvoices = async () => (await one<{ value: string }>("SELECT value FROM settings WHERE key = 'email_invoices'"))?.value === "1";
const day = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d.slice(0, 10) + "T00:00:00Z"));
export const billingEmail = async (v: Invoice) => (JSON.parse((await one<{ billing: string }>("SELECT billing FROM brands WHERE id = ?", v.brand_id))?.billing ?? "{}") as Party).email || v.buyer.email || "";
export async function invoiceEmail(v: Invoice, kind: "invoice" | "reminder" | "receipt") {
  const to = await billingEmail(v), from = v.seller.name || (await brand(null)).name;
  if (!to) throw new Error("Add this customer's billing email first, in their billing details.");
  const main = (await one<{ id: number }>("SELECT id FROM brands WHERE main = 1"))!.id; // invoices come from you, so they wear your brand, not the customer's
  const cell = (s: string, right = false, bold = false) => `<td style="padding:9px 0;border-top:1px solid #e6e5ea;vertical-align:top${right ? ";text-align:right;white-space:nowrap;padding-left:16px" : ""}${bold ? ";font-weight:600" : ""}">${s}</td>`;
  const money: [string, number][] = [["Subtotal", v.subtotal], ...v.taxes.map((t) => [t.label, t.amount] as [string, number]), ["Total", v.total]];
  const who = (t: string, p: Party) => [t, p.name, p.address, p.state, p.gstin && `GSTIN ${p.gstin}`].filter(Boolean) as string[];
  const parties = [who("From", v.seller), who("To", v.buyer)];
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;font-size:14px"><tr>${parties.map((p) => `<td width="50%" style="vertical-align:top;padding-right:12px"><span style="color:#66636f">${p[0]}</span><br>${p.slice(1).map((x) => esc(x).replace(/\n/g, "<br>")).join("<br>")}</td>`).join("")}</tr></table>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">${v.items.map((i) => `<tr>${cell(esc(i.text) + (i.qty > 1 ? `<br><span style="color:#66636f">${i.qty} at ${rupees(i.rate)}</span>` : ""))}${cell(rupees(i.amount), true)}</tr>`).join("")}${money.map(([k, n]) => `<tr>${cell(k, false, k === "Total")}${cell(rupees(n), true, k === "Total")}</tr>`).join("")}</table>`;
  const rows = [...parties.map((p) => p.join("\n") + "\n"), ...v.items.map((i) => `${i.text}${i.qty > 1 ? ` (${i.qty} at ${rupees(i.rate)})` : ""}: ${rupees(i.amount)}`), ...money.map(([k, n]) => `${k}: ${rupees(n)}`)];
  const paid = kind === "receipt", late = v.due_on < today();
  return queue({ kind, brandId: main, to, refId: v.id, from, replyTo: v.seller.email, subject: paid ? `Payment received for invoice ${v.number}` : kind === "reminder" ? `Reminder: invoice ${v.number} is ${late ? "overdue" : "due"}` : `Invoice ${v.number} from ${from}`, letter: {
    title: paid ? "Payment received, thank you" : `${v.seller.gstin ? "Tax invoice" : "Invoice"} ${v.number}`,
    lines: paid ? [`We've received ${rupees(v.total)} for invoice ${v.number}.${v.reference ? ` Reference: ${v.reference}.` : ""}`] : [kind === "reminder" ? `${rupees(v.total)} ${late ? "was" : "is"} due on ${day(v.due_on)}. If you've already paid, please ignore this.` : `${rupees(v.total)} is due by ${day(v.due_on)}.`, `Invoice date: ${day(v.issued_on)}`],
    table, rows, ...(linksWork() ? { button: { label: paid || !razorpayReady() ? "See the invoice" : "See and pay the invoice", url: `${baseUrl()}/billing/${v.id}` }, after: ["You'll need to sign in to open it."] } : {}) } });
}
export const testEmail = async (u: Person) => queue({ kind: "test", brandId: null, to: u.email, refId: u.id, from: (await brand(null)).name, subject: "BeeVoice can send email", letter: { title: "Email is working", lines: ["Invites, password resets and invoices can now be sent by email."] } });
