import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beevoice-feat-"));
Object.assign(process.env, { BEEVOICE_DB: path.join(dir, "t.db"), BEEVOICE_NO_SAMPLES: "1", PUBLIC_URL: "https://bv.test", GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsec", RAZORPAY_KEY_ID: "rk", RAZORPAY_KEY_SECRET: "rsec", RAZORPAY_WEBHOOK_SECRET: "rhook" });
for (const k of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "APP_SECRET"]) delete process.env[k];
import assert from "node:assert/strict"; import crypto from "node:crypto"; import { after, before, test } from "node:test";
import * as bill from "../src/lib/billing"; import { book, cancelBooking, slotsFor } from "../src/lib/booking";
import * as calls from "../src/lib/calls"; import { all, getAgent, iso, one, publish, run, saveDraft, sqliteHandle } from "../src/lib/db";
import { detectLang, parsePhone } from "../src/lib/lang"; import { languagesOf, REGIONAL, REGIONS, welcome } from "../src/lib/languages";
import { deleteOldRecordings, Recorder, recordingPath, storeRecording } from "../src/lib/recordings"; import * as sync from "../src/lib/sync";
import { setNowForTests } from "../src/lib/time"; import type { AgentConfig, Lang } from "../src/lib/types";

const T0 = new Date("2026-12-25T04:40:00Z"); setNowForTests(T0);
let brand: number;
before(async () => { brand = (await getAgent(1))!.brand_id; });
after(async () => { (await sqliteHandle()).close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
type Hit = { url: string; method: string; body: string; headers: Record<string, string> };
let hits: Hit[] = [], reply: (h: Hit) => unknown = () => ({});
globalThis.fetch = (async (u: string | URL, i: RequestInit = {}) => { const h = { url: String(u), method: i.method ?? "GET", body: i.body ? String(i.body) : "", headers: Object.fromEntries(new Headers(i.headers).entries()) }; hits.push(h); const r = reply(h); return r instanceof Response ? r : Response.json(r); }) as typeof fetch;
const setup = async (p: Partial<AgentConfig>, id = 1) => { await saveDraft(id, { ...(await getAgent(id))!.draft, ...p }); await publish(id); return (await getAgent(id))!.published!; };

test("each language is recognised by its script, and Marathi is told from Hindi", () => {
  const every: Lang[] = ["en", "hi", "hing", ...REGIONS];
  for (const r of REGIONS) assert.equal(detectLang(REGIONAL[r].welcome, "en", every), r, r);
  assert.equal(detectLang("मुझे कल डॉक्टर से मिलना है", "en", every), "hi"); assert.equal(detectLang("मला उद्या भेट हवी आहे", "hi", every), "mr"); assert.equal(detectLang("ठीक", "mr", every), "mr");
  assert.equal(detectLang("வணக்கம்", "en", ["en", "hi", "hing"]), "en", "a language that is off is not used"); assert.equal(detectLang("9876543210", "ta", ["en", "ta"]), "ta", "digits keep the language");
  assert.equal(parsePhone("௯௮௭௬௫௪௩௨௧௦"), parsePhone("9876543210")); assert.equal(parsePhone("৯৮৭৬৫৪৩২১০"), parsePhone("9876543210"));
});
test("without AI, a regional caller can leave a message, and emergencies come first", async () => {
  await setup({ languages: ["ta", "mr"], mainLang: "ta", record: true, recordDays: 30, transferNumber: "" });
  const c = await calls.startCall({ agentId: 1, channel: "browser" }); assert.equal(c.lang, "ta"); assert.match(c.text, /பதிவு செய்யப்படுகிறது/);
  await calls.processTurn(c.callId, "எனக்கு ஒரு சந்திப்பு வேண்டும்"); await calls.processTurn(c.callId, "என் பெயர் குமார்");
  assert.match((await calls.processTurn(c.callId, "௯௮௭௬௫௪௩௨௧௦")).text, /குமார்/);
  const l = (await one<{ name: string; phone: string }>("SELECT * FROM leads WHERE call_id = ?", c.callId))!; assert.equal(l.name, "குமார்"); assert.match(l.phone, /9876543210$/);
  assert.equal((await calls.processTurn(c.callId, "இல்லை நன்றி")).ended, "completed");
  const e = await calls.startCall({ agentId: 1, channel: "browser" }); assert.match((await calls.processTurn(e.callId, "अवघड, छातीत दुखत आहे")).text, /112/); await calls.endCall(e.callId);
  assert.deepEqual(languagesOf((await getAgent(1))!.published!), ["en", "hi", "hing", "ta", "mr"]); assert.ok(!welcome({ ...(await getAgent(1))!.published!, record: false }, "en").includes("recorded"));
});
test("staff take over: the receptionist stays quiet, only that person speaks, and it lapses if they leave", async () => {
  const c = await calls.startCall({ agentId: 1, channel: "browser", lang: "en" }), said: string[] = [];
  calls.lines.set(c.callId, { staff: (t) => said.push(t), hush: () => said.push("(hush)"), finish: () => {} });
  await calls.takeOver(c.callId, { id: 7, name: "Mia" }); await assert.rejects(calls.takeOver(c.callId, { id: 8, name: "Sam" }), /already/); await assert.rejects(calls.staffSay(c.callId, 8, "x"), /Take over/);
  const r = await calls.processTurn(c.callId, "Hello?"); assert.equal(r.held, true); await calls.staffSay(c.callId, 7, "Hi, this is Mia."); assert.deepEqual(said, ["(hush)", "Hi, this is Mia."]);
  assert.deepEqual((await calls.getTurns(c.callId)).map((t) => t.role), ["agent", "action", "caller", "staff"]);
  setNowForTests(new Date(+T0 + 60_000)); assert.equal(await calls.isTaken(c.callId), false); assert.equal((await calls.processTurn(c.callId, "What are the fees?")).held, false); setNowForTests(T0);
  await calls.handBack(c.callId, "Mia"); calls.lines.delete(c.callId); await calls.endCall(c.callId); await assert.rejects(calls.takeOver(c.callId, { id: 7, name: "Mia" }), /ended/);
});
test("an interrupted reply keeps only what was heard", async () => { const c = await calls.startCall({ agentId: 2, channel: "browser" }); await calls.cutShort(c.callId, "Hello, thank"); const t = (await calls.getTurns(c.callId))[0]; assert.equal(t.text, "Hello, thank…"); assert.equal(t.kind, "cut"); });
test("recordings: both sides in step, and deleted on time", async () => {
  const c = await calls.startCall({ agentId: 1, channel: "browser" }), r = new Recorder(c.callId, 8000);
  r.caller(Buffer.alloc(1600, 1)); r.agent(Buffer.alloc(800, 2)); r.caller(Buffer.alloc(1600, 1)); r.finish();
  const b = fs.readFileSync(recordingPath(`${c.callId}.wav`)); assert.equal(b.length, 44 + 3200 * 2); assert.equal(b.readUInt16LE(22), 2); assert.equal(b.readUInt32LE(24), 8000);
  assert.deepEqual([...b.subarray(44, 48)], [1, 1, 0, 0]); assert.deepEqual([...b.subarray(44 + 3200, 44 + 3204)], [1, 1, 2, 2]); assert.equal(fs.readdirSync(path.join(dir, "recordings")).filter((f) => f.endsWith(".part")).length, 0);
  await storeRecording(c.callId, "wav", b); setNowForTests(new Date(+T0 + 29 * 864e5)); await deleteOldRecordings(true); assert.ok(fs.existsSync(recordingPath(`${c.callId}.wav`)));
  setNowForTests(new Date(+T0 + 31 * 864e5)); await deleteOldRecordings(true); assert.ok(!fs.existsSync(recordingPath(`${c.callId}.wav`))); assert.equal((await calls.getCall(c.callId))!.recording, "removed"); setNowForTests(T0);
});

test("Google Calendar: busy times are not offered, bookings are sent once, cancelling removes them", async () => {
  const cfg = (await getAgent(1))!.published!, doc = cfg.resources[0].name, date = "2026-12-28", free = await slotsFor(1, cfg, doc, date), busy = free[2].slice(-5);
  reply = (h) => h.url.includes("/token") ? { access_token: "at", refresh_token: "rt", expires_in: 3600, scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy" }
    : h.url.includes("/freeBusy") ? { calendars: Object.fromEntries(JSON.parse(h.body).items.map((i: { id: string }) => [i.id, { busy: [{ start: `${date}T${busy}:00+05:30`, end: `${date}T${busy}:00+05:30`.replace(/:00\+/, ":59+") }] }])) } : {};
  await sync.connectGoogle(brand, "code"); assert.equal((await sync.getLinks(brand))[0].error, "");
  assert.ok(!(await all<{ data: string }>("SELECT data FROM links")).some((r) => r.data.includes("rt")), "keys are encrypted");
  const now = await slotsFor(1, cfg, doc, date); assert.ok(!now.includes(free[2])); assert.ok(now.includes(free[0]) && now.includes(free[4]));
  const b = await book(cfg, { agentId: 1, callId: null, resource: doc, date, time: free[0].slice(-5), name: "Ravi", phone: "+919876543210" }); assert.ok(b.ok);
  hits = []; await sync.runJobs(); const add = hits.find((h) => h.url.endsWith("/events"))!; assert.match(JSON.parse(add.body).id, /^bv[0-9a-f]{40}$/); assert.match(JSON.parse(add.body).start.dateTime, /^2026-12-28T.*\+05:30$/);
  hits = []; await sync.runJobs(); assert.equal(hits.length, 0, "sent once"); await cancelBooking(b.id); await sync.runJobs(); assert.equal(hits.filter((h) => h.method === "DELETE" && h.url.endsWith(JSON.parse(add.body).id)).length, 1);
  reply = () => new Response("no", { status: 500 }); await sync.refreshBusy(brand); assert.ok((await sync.getLinks(brand))[0].error); assert.ok(!(await slotsFor(1, cfg, doc, date)).includes(free[2]), "the last good copy is kept");
});
test("HubSpot: contact by phone with a note; failures retry, then wait for a person", async () => {
  await sync.saveLink(brand, "hubspot", { token: "tok" }); reply = (h) => (h.url.endsWith("/search") ? { results: [] } : { id: "55" });
  const c = await calls.startCall({ agentId: 1, channel: "browser", lang: "en" }), at = iso();
  const id = (await run("INSERT INTO leads (agent_id, call_id, name, phone, requirement, details, score, status, created_at) VALUES (1,?,?,?,?,?,?,?,?)", c.callId, "Ann <b>", "+919811111111", "Fees <script>", "{}", "warm", "new", at)).lastInsertRowid;
  await sync.onLead(id); hits = []; await sync.runJobs(); assert.equal(hits.length, 0, "waits for more details"); setNowForTests(new Date(+T0 + 20_000)); await sync.runJobs();
  assert.deepEqual(hits.map((h) => h.url.split("/").at(-1)), ["search", "contacts", "notes"]); assert.ok(!hits[2].body.includes("<script>")); assert.equal(hits[0].headers.authorization, "Bearer tok");
  await sync.onLead(id); reply = () => new Response("down", { status: 503 });
  for (let i = 1; i < 9; i++) { setNowForTests(new Date(+T0 + i * 30 * 864e5)); await sync.runJobs(); }
  assert.equal((await one<{ s: string }>("SELECT status s FROM jobs WHERE kind='hubspot' ORDER BY id DESC LIMIT 1"))!.s, "failed"); setNowForTests(T0); await sync.retryFailed(brand, "hubspot"); reply = () => ({ results: [{ id: "55" }] }); await sync.runJobs();
  assert.equal((await one<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE status = 'failed' AND kind='hubspot'"))!.n, 0);
});
test("webhook: signed, and never sent to a private address", async () => {
  await sync.saveLink(brand, "webhook", { url: "https://93.184.216.34/hook", secret: "s3" }); hits = []; reply = () => ({}); await sync.sendWebhook(brand, "test", 0);
  assert.equal(hits[0].headers["x-beevoice-signature"], crypto.createHmac("sha256", "s3").update(hits[0].body).digest("hex"));
  for (const u of ["https://127.0.0.1/x", "https://10.0.0.8/x", "https://169.254.169.254/"]) { await sync.saveLink(brand, "webhook", { url: u, secret: "s" }); hits = []; await assert.rejects(sync.sendWebhook(brand, "test", 0)); assert.equal(hits.length, 0); }
  await sync.removeLink(brand, "webhook"); await sync.removeLink(brand, "google"); await sync.removeLink(brand, "hubspot");
});

const minutes = (secs: number, at: string, channel = "phone") => run("INSERT INTO calls (agent_id, channel, caller_phone, language, started_at, status, duration, config, state) VALUES (1,?,'','en',?,'completed',?,'{}','{}')", channel, at, secs);
test("billing: month lengths, usage, extra minutes, GST and invoice numbers", async () => {
  assert.equal(bill.monthsAfter("2027-01-31", 1), "2027-02-28"); assert.equal(bill.monthsAfter("2027-01-31", 2), "2027-03-31"); assert.equal(bill.monthsAfter("2027-12-15", 1), "2028-01-15");
  await run("INSERT INTO plans (name, price, minutes, extra, agents) VALUES ('Test', 499900, 10, 250, 1)"); await run("INSERT INTO settings VALUES ('seller', ?)", JSON.stringify({ name: "Seller", address: "x", state: "Haryana", gstin: "06ABCDE1234F1Z5" }));
  assert.equal(await bill.mayAnswer(brand), true, "no plan means no limit"); await bill.choosePlan(brand, 1, false); const first = (await bill.listInvoices(brand))[0];
  assert.equal(first.number, "BV/26-27/0001"); assert.equal(first.subtotal, 499900); assert.deepEqual(first.taxes, [{ label: "CGST 9%", amount: 44991 }, { label: "SGST 9%", amount: 44991 }]); assert.equal(first.total, 589882);
  await minutes(61, "2026-12-26T05:00:00Z"); await minutes(600, "2026-12-27T05:00:00Z"); await minutes(6000, "2026-12-27T05:00:00Z", "browser"); await minutes(60, "2026-12-24T05:00:00Z");
  const u = (await bill.usage(brand))!; assert.equal(u.used, 12); assert.equal(u.over, 2); assert.equal(await bill.mayAnswer(brand), true); await bill.choosePlan(brand, 1, true); assert.equal(await bill.mayAnswer(brand), false); assert.equal(await bill.mayAddAgent(brand), false);
  await run("UPDATE brands SET billing = ? WHERE id = ?", JSON.stringify({ gstin: "27ABCDE1234F1Z5" }), brand); setNowForTests(new Date("2027-01-26T05:00:00Z")); await bill.billFinishedMonths(); await bill.billFinishedMonths();
  const list = await bill.listInvoices(brand); assert.equal(list.length, 2); assert.deepEqual(list[0].items.map((i) => i.amount), [499900, 500]); assert.equal(list[0].taxes[0].label, "IGST 18%"); assert.equal(list[0].total, 500400 + 90072); assert.equal(await bill.mayAnswer(brand), true);
  await bill.cancelPlan(brand, true); setNowForTests(new Date("2027-04-26T05:00:00Z")); await bill.billFinishedMonths(); assert.equal((await bill.listInvoices(brand)).length, 2); assert.equal(await bill.usage(brand), null);
  await bill.choosePlan(brand, 1, false); assert.equal((await bill.listInvoices(brand))[0].number, "BV/27-28/0001", "numbers restart each April"); setNowForTests(T0);
});
test("payment is accepted only with Razorpay's signature, the right link and the full amount", async () => {
  const [v] = await bill.listInvoices(brand); reply = () => ({ id: "plink_1", short_url: "https://rzp.io/i/x" }); hits = [];
  assert.equal(await bill.payUrl(v.id), "https://rzp.io/i/x"); assert.equal(await bill.payUrl(v.id), "https://rzp.io/i/x"); assert.equal(hits.length, 1); assert.equal(JSON.parse(hits[0].body).amount, v.total);
  const hook = async (e: object, k = "rhook") => { const raw = JSON.stringify(e); return bill.confirmWebhook(raw, crypto.createHmac("sha256", k).update(raw).digest("hex")); }, paid = (id: string, amount: number, currency = "INR") => ({ event: "payment_link.paid", payload: { payment_link: { entity: { id, amount_paid: amount, currency } }, payment: { entity: { id: "pay_1" } } } });
  assert.equal(await hook(paid("plink_1", v.total), "wrong"), false); await hook(paid("plink_1", v.total - 1)); await hook(paid("plink_1", v.total, "USD")); await hook(paid("plink_2", v.total)); assert.equal((await bill.getInvoice(v.id))!.status, "due");
  const q = (sig: string, status = "paid") => new URLSearchParams({ razorpay_payment_link_id: "plink_1", razorpay_payment_link_reference_id: v.number, razorpay_payment_link_status: status, razorpay_payment_id: "pay_1", razorpay_signature: sig });
  assert.equal(await bill.confirmReturn(q("0".repeat(64))), null); assert.equal((await bill.getInvoice(v.id))!.status, "due");
  assert.equal(await bill.confirmReturn(q(crypto.createHmac("sha256", "rsec").update(`plink_1|${v.number}|paid|pay_1`).digest("hex"))), v.id); assert.equal((await bill.getInvoice(v.id))!.status, "paid"); assert.equal(await hook(paid("plink_1", v.total)), true);
  await assert.rejects(bill.payUrl(v.id), /isn't waiting/); await assert.rejects(bill.voidInvoice(v.id), /isn't waiting/);
  const due = (await bill.listInvoices(brand)).find((x) => x.status === "due")!; await bill.payUrl(due.id).catch(() => {});
  const other = (await bill.listInvoices(brand)).filter((x) => x.status === "due" && !x.pay_id)[0]; await bill.settleByHand(other.id, "UTR 1"); assert.equal((await bill.getInvoice(other.id))!.reference, "UTR 1");
});
