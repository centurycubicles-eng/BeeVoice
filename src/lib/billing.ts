import crypto from "node:crypto";
import { all, iso, one, run, tx } from "./db";
import { autoInvoices, billingEmail, emailReady, invoiceEmail } from "./email";
import { baseUrl, sameText } from "./secrets";
import { addDays, today } from "./time";

// All money is in whole paise, never fractions of a rupee.
export type Plan = { id: number; name: string; price: number; minutes: number; extra: number; agents: number; archived: number };
export type Subscription = { brand_id: number; plan_id: number; next_plan_id: number | null; started_on: string; period_start: string; period_end: string; hard_stop: number; cancel_at_end: number; status: "active" | "ended" };
export type Party = { name?: string; address?: string; state?: string; gstin?: string; email?: string };
export type Item = { text: string; qty: number; rate: number; amount: number };
export type Invoice = { id: number; brand_id: number; number: string; issued_on: string; due_on: string; seller: Party; buyer: Party; items: Item[]; subtotal: number; taxes: { label: string; amount: number }[]; total: number; status: "due" | "paid" | "void"; paid_at: string | null; reference: string; pay_id: string | null; pay_url: string | null };

export const rupees = (p: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: p % 100 ? 2 : 0 }).format(p / 100);
export const listPlans = (every = false) => all<Plan>(`SELECT * FROM plans ${every ? "" : "WHERE archived = 0"} ORDER BY price`);
export const getPlan = (id: number) => one<Plan>("SELECT * FROM plans WHERE id = ?", id);
export const getSub = (brandId: number) => one<Subscription>("SELECT * FROM subscriptions WHERE brand_id = ?", brandId);
const active = async (brandId: number) => { const s = await getSub(brandId); return s?.status === "active" ? s : undefined; };
export const seller = async (): Promise<Party> => JSON.parse((await one<{ value: string }>("SELECT value FROM settings WHERE key = 'seller'"))?.value ?? "{}");
export const buyer = async (brandId: number): Promise<Party> => JSON.parse((await one<{ billing: string }>("SELECT billing FROM brands WHERE id = ?", brandId))?.billing ?? "{}");

/** The same day each month, or the last day of shorter months. */
export function monthsAfter(start: string, n: number) {
  const [y, m, d] = start.split("-").map(Number), first = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.toISOString().slice(0, 8)}${String(Math.min(d, last)).padStart(2, "0")}`;
}
function nextEnd(s: { started_on: string }, after: string) { let n = 1; while (monthsAfter(s.started_on, n) <= after) n++; return monthsAfter(s.started_on, n); }

/** Real phone calls only, each rounded up to a full minute. Test calls and samples are free. */
export async function minutesUsed(brandId: number, from: string, to: string) {
  const at = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
  return (await one<{ n: number }>("SELECT COALESCE(SUM((c.duration + 59) / 60), 0) n FROM calls c JOIN agents a ON a.id = c.agent_id WHERE a.brand_id = ? AND c.channel = 'phone' AND c.sample = 0 AND c.started_at >= ? AND c.started_at < ?", brandId, at(from), at(to)))!.n;
}
export async function usage(brandId: number) {
  const s = await active(brandId); if (!s) return null;
  const plan = (await getPlan(s.plan_id))!, used = await minutesUsed(brandId, s.period_start, s.period_end);
  return { sub: s, plan, used, over: Math.max(0, used - plan.minutes), agents: (await one<{ n: number }>("SELECT COUNT(*) n FROM agents WHERE brand_id = ?", brandId))!.n };
}
/** False only when this customer chose to stop at their limit. */
export const mayAnswer = async (brandId: number) => { const u = await usage(brandId); return !u || !u.sub.hard_stop || u.used < u.plan.minutes; };
export const mayAddAgent = async (brandId: number) => { const u = await usage(brandId); return !u || u.agents < u.plan.agents; };

export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
async function issue(brandId: number, items: Item[]) {
  const subtotal = items.reduce((n, i) => n + i.amount, 0);
  if (!subtotal) return null;
  const from = await seller(), name = (await one<{ name: string }>("SELECT name FROM brands WHERE id = ?", brandId))!.name, to = { ...(await buyer(brandId)) };
  to.name ||= name;
  // GST applies only once the seller's own GST number is set. Within one state it is split in two.
  const home = from.gstin?.slice(0, 2), there = to.gstin?.slice(0, 2), same = there ? home === there : !to.state || to.state.toLowerCase() === from.state?.toLowerCase(), half = Math.round(subtotal * 0.09);
  const taxes = !from.gstin ? [] : same ? [{ label: "CGST 9%", amount: half }, { label: "SGST 9%", amount: half }] : [{ label: "IGST 18%", amount: Math.round(subtotal * 0.18) }];
  const on = today(), y = +on.slice(0, 4) - (on.slice(5) < "04-01" ? 1 : 0), series = `BV/${y % 100}-${String((y + 1) % 100).padStart(2, "0")}/`;
  const last = (await one<{ n: number }>("SELECT MAX(CAST(substr(number, ?) AS INTEGER)) n FROM invoices WHERE number LIKE ?", series.length + 1, series + "%"))!.n ?? 0;
  const id = (await run("INSERT INTO invoices (brand_id, number, issued_on, due_on, seller, buyer, items, subtotal, taxes, total) VALUES (?,?,?,?,?,?,?,?,?,?)", brandId, series + String(last + 1).padStart(4, "0"), on, addDays(on, 15),
    JSON.stringify(from), JSON.stringify(to), JSON.stringify(items), subtotal, JSON.stringify(taxes), subtotal + taxes.reduce((n, t) => n + t.amount, 0))).lastInsertRowid;
  await autoEmail(id, "invoice");
  return id;
}
/** Queues an email if you've chosen to send them automatically. A customer without a billing email is skipped. */
async function autoEmail(id: number, kind: "invoice" | "receipt") {
  const v = (await getInvoice(id))!;
  if (emailReady() && (await autoInvoices()) && (await billingEmail(v))) {
    try { await invoiceEmail(v, kind); } catch (e) { console.error("Invoice email:", (e as Error).message); }
  }
}
const fee = (p: Plan, a: string, b: string): Item => ({ text: `${p.name} plan, ${a} to ${addDays(b, -1)}`, qty: 1, rate: p.price, amount: p.price });
const extras = (p: Plan, used: number, a: string, b: string): Item[] => { const n = Math.max(0, used - p.minutes); return n && p.extra ? [{ text: `Extra minutes, ${a} to ${addDays(b, -1)}`, qty: n, rate: p.extra, amount: n * p.extra }] : []; };

export async function choosePlan(brandId: number, planId: number, hardStop: boolean) {
  const p = await getPlan(planId);
  if (!p || (p.archived && (await active(brandId))?.plan_id !== planId)) throw new Error("Choose a plan.");
  await tx(async () => {
    const s = await active(brandId);
    if (s) { await run("UPDATE subscriptions SET next_plan_id = ?, hard_stop = ?, cancel_at_end = 0 WHERE brand_id = ?", planId === s.plan_id ? null : planId, +hardStop, brandId); return; }
    const on = today(), end = nextEnd({ started_on: on }, on);
    await run("INSERT INTO subscriptions (brand_id, plan_id, started_on, period_start, period_end, hard_stop) VALUES (?,?,?,?,?,?) ON CONFLICT(brand_id) DO UPDATE SET plan_id = excluded.plan_id, next_plan_id = NULL, started_on = excluded.started_on, period_start = excluded.period_start, period_end = excluded.period_end, hard_stop = excluded.hard_stop, cancel_at_end = 0, status = 'active'", brandId, planId, on, on, end, +hardStop);
    await issue(brandId, [fee(p, on, end)]);
  });
}
export const cancelPlan = (brandId: number, yes: boolean) => run("UPDATE subscriptions SET cancel_at_end = ? WHERE brand_id = ? AND status = 'active'", +yes, brandId);

/** Closes finished months, waiting for any call still in progress: charges extra minutes for the past month and the plan fee for the next. */
export async function billFinishedMonths() {
  await tx(async () => {
    for (const row of await all<Subscription>("SELECT * FROM subscriptions s WHERE status = 'active' AND period_end <= ? AND NOT EXISTS (SELECT 1 FROM calls c JOIN agents a ON a.id = c.agent_id WHERE a.brand_id = s.brand_id AND c.channel = 'phone' AND c.status = 'live')", today())) {
      let s = row;
      while (s.period_end <= today()) {
        const past = (await getPlan(s.plan_id))!, extra = extras(past, await minutesUsed(s.brand_id, s.period_start, s.period_end), s.period_start, s.period_end);
        if (s.cancel_at_end) { await issue(s.brand_id, extra); await run("UPDATE subscriptions SET status = 'ended' WHERE brand_id = ?", s.brand_id); break; }
        const plan = (await getPlan(s.next_plan_id ?? s.plan_id))!, start = s.period_end, end = nextEnd(s, start);
        await run("UPDATE subscriptions SET plan_id = ?, next_plan_id = NULL, period_start = ?, period_end = ? WHERE brand_id = ?", plan.id, start, end, s.brand_id);
        await issue(s.brand_id, [fee(plan, start, end), ...extra]);
        s = (await getSub(s.brand_id))!;
      }
    }
  });
}

type Row = Omit<Invoice, "seller" | "buyer" | "items" | "taxes"> & Record<"seller" | "buyer" | "items" | "taxes", string>;
const read = (r: Row): Invoice => ({ ...r, seller: JSON.parse(r.seller), buyer: JSON.parse(r.buyer), items: JSON.parse(r.items), taxes: JSON.parse(r.taxes) });
export const getInvoice = async (id: number) => { const r = await one<Row>("SELECT * FROM invoices WHERE id = ?", id); return r && read(r); };
export const listInvoices = async (brandId: number | null) => (await all<Row>(`SELECT * FROM invoices ${brandId === null ? "" : "WHERE brand_id = ?"} ORDER BY id DESC LIMIT 200`, ...(brandId === null ? [] : [brandId]))).map(read);
export async function markPaid(id: number, reference: string) {
  const ok = (await run("UPDATE invoices SET status = 'paid', paid_at = ?, reference = ? WHERE id = ? AND status = 'due'", iso(), reference.slice(0, 120), id)).changes > 0;
  if (ok) {
    await run("UPDATE emails SET status = 'failed', body = '', error = 'Not sent, because the invoice was paid first.' WHERE ref_id = ? AND kind IN ('invoice','reminder') AND status = 'waiting'", id);
    await autoEmail(id, "receipt"); // once only: a repeated payment notice changes nothing
  }
  return ok;
}

// ---- Razorpay ----
export const razorpayReady = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
async function razorpay(path: string, body: object) {
  const r = await fetch("https://api.razorpay.com/v1" + path, { method: "POST", signal: AbortSignal.timeout(15_000), body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Authorization: "Basic " + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64") } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Razorpay couldn't do this: ${j.error?.description ?? r.status}`);
  return j;
}
export async function payUrl(id: number) {
  const v = await getInvoice(id);
  if (!v || v.status !== "due") throw new Error("This invoice isn't waiting for payment.");
  if (!razorpayReady()) throw new Error("Online payment isn't set up yet.");
  if (v.pay_url) return v.pay_url;
  const j = await razorpay("/payment_links", { amount: v.total, currency: "INR", accept_partial: false, reference_id: v.number, description: `Invoice ${v.number}`, customer: { name: v.buyer.name, ...(v.buyer.email ? { email: v.buyer.email } : {}) },
    notify: { sms: false, email: false }, callback_url: `${baseUrl()}/api/razorpay/return`, callback_method: "get" });
  if (!/^https:\/\//.test(j.short_url)) throw new Error("Razorpay didn't return a payment page.");
  await run("UPDATE invoices SET pay_id = ?, pay_url = ? WHERE id = ?", j.id, j.short_url, id);
  return j.short_url as string;
}
/** Closes the payment page first, so nobody can pay an invoice that is already settled. */
async function closePage(id: number) {
  const v = await getInvoice(id);
  if (!v || v.status !== "due") throw new Error("This invoice isn't waiting for payment.");
  if (v.pay_id) await razorpay(`/payment_links/${v.pay_id}/cancel`, {});
}
export async function settleByHand(id: number, reference: string) { await closePage(id); await markPaid(id, reference); }
export async function voidInvoice(id: number) {
  await closePage(id);
  await run("UPDATE invoices SET status = 'void' WHERE id = ? AND status = 'due'", id);
  await run("UPDATE emails SET status = 'failed', body = '', error = 'Not sent, because the invoice was cancelled.' WHERE ref_id = ? AND kind IN ('invoice','reminder') AND status = 'waiting'", id);
}
const hmac = (s: string, k: string) => crypto.createHmac("sha256", k).update(s).digest("hex");
/** The customer's browser coming back from Razorpay. */
export async function confirmReturn(q: URLSearchParams) {
  const g = (k: string) => q.get("razorpay_" + k) ?? "";
  if (!razorpayReady() || !sameText(hmac([g("payment_link_id"), g("payment_link_reference_id"), g("payment_link_status"), g("payment_id")].join("|"), process.env.RAZORPAY_KEY_SECRET!), g("signature"))) return null;
  const v = await one<{ id: number }>("SELECT id FROM invoices WHERE pay_id = ? AND number = ?", g("payment_link_id"), g("payment_link_reference_id"));
  if (v && g("payment_link_status") === "paid") await markPaid(v.id, g("payment_id"));
  return v?.id ?? null;
}
/** Razorpay's own notice, which arrives even if the customer closes the page after paying. */
export async function confirmWebhook(raw: string, signature: string) {
  const k = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!k || !sameText(hmac(raw, k), signature)) return false;
  const e = JSON.parse(raw), l = e.payload?.payment_link?.entity;
  if (e.event !== "payment_link.paid" || !l) return true;
  const v = await one<{ id: number; total: number }>("SELECT id, total FROM invoices WHERE pay_id = ?", l.id);
  if (v && l.currency === "INR" && l.amount_paid >= v.total) await markPaid(v.id, e.payload?.payment?.entity?.id ?? l.id);
  return true;
}
