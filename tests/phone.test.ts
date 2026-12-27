import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beevoice-phone-"));
Object.assign(process.env, { BEEVOICE_DB: path.join(dir, "t.db"), BEEVOICE_NO_SAMPLES: "1", PUBLIC_URL: "https://bv.test", TWILIO_AUTH_TOKEN: "tw", EXOTEL_STREAM_KEY: "exkey", KNOWLARITY_STREAM_KEY: "knkey", SARVAM_API_KEY: "sv" });
for (const k of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "TWILIO_ACCOUNT_SID"]) delete process.env[k];
import assert from "node:assert/strict"; import crypto from "node:crypto"; import http from "node:http"; import type { AddressInfo } from "node:net"; import { after, before, test } from "node:test";
import WebSocket, { WebSocketServer } from "ws";
import * as calls from "../src/lib/calls"; import { getAgent, one, publish, run, saveDraft, sqliteHandle } from "../src/lib/db"; import { samePhone } from "../src/lib/phone";
import { voiceUpgrade } from "../src/phone"; import { GET as exotel } from "../src/app/api/exotel/[step]/route"; import type { AgentConfig, Call } from "../src/lib/types";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T | undefined | null | false | Promise<T | undefined | null | false>, what: string, ms = 6000): Promise<T> { for (let i = 0; i < ms / 20; i++) { const v = await f(); if (v) return v; await wait(20); } throw new Error("Timed out: " + what); }
let ears: WebSocket[] = [], heardBytes = 0, sttUrl = "", spoken: { text: string; language_code: string }[] = [], base = "";
const sarvam = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { const j = JSON.parse(b); spoken.push(j); assert.equal(req.headers["api-subscription-key"], "sv"); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ audios: [Buffer.alloc(Math.min(j.text.length, 60) * 1000 * (j.speech_sample_rate / 8000), 7).toString("base64")] })); }); });
const stt = new WebSocketServer({ server: sarvam }); stt.on("connection", (w, r) => { sttUrl = r.url!; ears.push(w); w.on("message", (d, bin) => { if (bin) heardBytes += (d as Buffer).length; }); });
const app = http.createServer(); app.on("upgrade", (q, s, h) => { if (!voiceUpgrade(q, s, h)) s.destroy(); });
const say = (event: string, text: string, language = "en-IN") => ears.at(-1)!.send(JSON.stringify({ event, text, language }));
const call = (id: string) => one<Call>("SELECT * FROM calls WHERE external_id = ?", id);
const setup = async (p: Partial<AgentConfig>, id = 1) => { await saveDraft(id, { ...(await getAgent(id))!.draft, ...p }); await publish(id); };
before(async () => { sarvam.listen(0, "127.0.0.1"); app.listen(0, "127.0.0.1"); await wait(100); process.env.SARVAM_BASE_URL = `http://127.0.0.1:${(sarvam.address() as AddressInfo).port}`; base = `ws://127.0.0.1:${(app.address() as AddressInfo).port}`; await setup({ phoneNumber: "+918041234567", transferNumber: "+911140000000", record: true, recordDays: 90 }); });
after(async () => { for (const w of [...stt.clients]) w.terminate(); sarvam.close(); app.close(); await wait(400); (await sqliteHandle()).close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); setTimeout(() => process.exit(), 200).unref(); });
const refused = (url: string, headers = {}) => new Promise<number>((r) => { const w = new WebSocket(base + url, { headers }); w.on("unexpected-response", (_, x) => r(x.statusCode!)); w.on("open", () => { w.close(); r(200); }); w.on("error", () => {}); });
const basic = (k: string) => ({ authorization: "Basic " + Buffer.from(`beevoice:${k}`).toString("base64") });

test("phone lines refuse anyone without the right key", async () => {
  assert.deepEqual(await Promise.all([refused("/voice/exotel"), refused("/voice/exotel", basic("wrong")), refused("/voice/knowlarity/nope"), refused("/voice/twilio"), refused("/voice/twilio", { "x-twilio-signature": "AAAA" }), refused("/voice/other")]), [403, 403, 403, 403, 403, 403]);
  assert.ok(samePhone("08041234567", "+918041234567") && samePhone("918041234567", "8041234567") && !samePhone("+15551234567", "+915551234567") && !samePhone("", ""));
});
function dialExotel(sid: string, to = "08041234567") {
  const got: { event: string; media?: { payload: string } }[] = [], ws = new WebSocket(base + "/voice/exotel", { headers: basic("exkey") }); let closed = false;
  ws.on("message", (d) => got.push(JSON.parse(String(d)))); ws.on("close", () => (closed = true));
  ws.on("open", () => { ws.send(JSON.stringify({ event: "connected" })); ws.send(JSON.stringify({ event: "start", stream_sid: "S1", start: { stream_sid: "S1", call_sid: sid, from: "09876543210", to, media_format: { sample_rate: "8000" } } })); });
  const mic = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ event: "media", stream_sid: "S1", media: { payload: Buffer.alloc(1600, 3).toString("base64") } })), 100);
  return { ws, got, hangUp: () => { clearInterval(mic); ws.close(); }, stop: () => clearInterval(mic), isClosed: () => closed, media: () => got.filter((g) => g.event === "media") };
}
test("Exotel: greets, stops when interrupted, answers, then transfers", async () => {
  const p = dialExotel("EX1"), t = Date.now(); ears = []; await until(() => p.media().length > 2, "greeting"); await until(() => ears.length, "listening");
  assert.ok(p.media().every((m) => Buffer.from(m.media!.payload, "base64").length % 320 === 0)); assert.equal((await call("EX1"))!.caller_phone, "+919876543210"); assert.match(sttUrl, /language_code=auto/);
  await wait(500); const sent = p.media().length * 0.1; assert.ok(sent < (Date.now() - t) / 1000 + 0.6, "sound is not sent far ahead"); await until(() => ears.at(-1)!.readyState === 1 && heardBytes > 0, "caller sound");
  say("transcript.partial", "what are"); await until(() => p.got.some((g) => g.event === "clear"), "interruption"); const n = p.media().length; await wait(250); assert.equal(p.media().length, n, "silent after an interruption");
  const id = (await call("EX1"))!.id; const t0 = await calls.getTurns(id); assert.equal(t0[0].kind, "cut"); assert.ok(t0[0].text.length < 60, t0[0].text);
  say("transcript.final", "What are the consultation fees?"); await until(() => p.media().length > n + 2, "reply"); assert.ok((await calls.getTurns(id)).some((x) => x.role === "agent" && /₹|rupees|fee/i.test(x.text)));
  say("transcript.final", "I want to talk to a manager"); await until(p.isClosed, "handover", 9000); p.stop(); assert.equal((await call("EX1"))!.status, "transferred");
  const ask = (step: string, key = "exkey") => exotel(new Request(`https://x/api/exotel/${step}?key=${key}&CallSid=EX1`), { params: Promise.resolve({ step }) });
  assert.equal((await ask("next", "bad")).status, 403); assert.equal((await ask("next")).status, 200); assert.deepEqual((await (await ask("connect")).json()).destination.numbers, ["+911140000000"]);
  await until(async () => /\.wav$/.test((await call("EX1"))!.recording), "recording saved"); assert.equal(calls.lines.has(id), false);
});
test("Exotel: hanging up ends the call, and an unknown number is refused", async () => {
  const p = dialExotel("EX2"); await until(() => p.media().length, "greeting"); p.hangUp(); await until(async () => (await call("EX2"))?.status === "completed", "end");
  const q = dialExotel("EX3", "0999"); await until(q.isClosed, "refusal"); q.stop(); assert.equal(await call("EX3"), undefined);
});
test("over the monthly limit, a stopped customer's caller goes to staff", async () => {
  const b = (await getAgent(1))!.brand_id; await run("INSERT INTO plans (name, price, minutes, extra, agents) VALUES ('T', 100, 0, 0, 5)"); await run("INSERT INTO subscriptions (brand_id, plan_id, started_on, period_start, period_end, hard_stop) VALUES (?,1,'2020-01-01','2020-01-01','2099-01-01',1)", b);
  const p = dialExotel("EX4"); await until(p.isClosed, "handover", 9000); p.stop(); assert.equal((await call("EX4"))!.status, "transferred"); await run("DELETE FROM subscriptions");
});
test("Knowlarity: raw sound both ways and its own goodbye", async () => {
  const ws = new WebSocket(base + "/voice/knowlarity/knkey"), got: { data: { audioContent: string; textContent?: string } }[] = []; ws.on("message", (d) => got.push(JSON.parse(String(d)))); ears = [];
  ws.on("open", () => { ws.send(JSON.stringify({ uuid: "KN1", sample_rate: 16000, from: "+919876543210", to: "+918041234567" })); });
  await until(() => got.length > 1, "greeting"); await until(() => ears[0]?.readyState === 1, "listening"); assert.match(sttUrl, /sample_rate=16000/); const h = heardBytes; ws.send(Buffer.alloc(3200)); await until(() => heardBytes > h, "caller sound");
  say("transcript.final", "I want to talk to a manager"); await until(() => got.some((g) => g.data.textContent === "asr_disconnect=true,parameter1=default"), "handover", 9000); ws.close();
});
const signed = (p: string) => ({ "x-twilio-signature": crypto.createHmac("sha1", "tw").update("wss://bv.test" + p).digest("base64") });
test("Twilio live voice: answers, records an interruption, lets staff in, and hands over", async () => {
  const id = (await calls.startCall({ agentId: 1, channel: "phone", externalId: "TW1", provider: "twilio" })).callId, got: Record<string, string>[] = [], ws = new WebSocket(base + "/voice/twilio", { headers: signed("/voice/twilio") }), send = (m: object) => ws.send(JSON.stringify(m));
  ws.on("message", (d) => got.push(JSON.parse(String(d)))); await new Promise((r) => ws.on("open", r)); send({ type: "setup", callSid: "TW1" }); await until(() => calls.lines.has(id), "line");
  send({ type: "interrupt", utteranceUntilInterrupt: "Thank you for" }); send({ type: "prompt", voicePrompt: "What are the consultation fees?", lang: "en-US", last: true }); await until(() => got.some((g) => g.type === "text"), "reply"); assert.equal((await calls.getTurns(id))[0].text, "Thank you for…");
  send({ type: "prompt", voicePrompt: "मुझे फीस बताइए", lang: "hi-IN", last: true }); await until(() => got.some((g) => g.type === "language" && g.ttsLanguage === "hi-IN"), "language change");
  await calls.takeOver(id, { id: 3, name: "Mia" }); const n = got.length; send({ type: "prompt", voicePrompt: "Hello?", last: true }); await wait(300); assert.equal(got.length, n + (got[n]?.type === "language" ? 1 : 0), "receptionist is quiet");
  await calls.staffSay(id, 3, "Mia here."); assert.ok(await until(() => got.some((g) => g.token === "Mia here."), "staff voice")); await calls.staffTransfer(id, "Mia"); const end = await until(() => got.find((g) => g.type === "end"), "end"); assert.ok(JSON.parse(end.handoffData).say); assert.equal((await call("TW1"))!.status, "transferred"); ws.close();
});
test("AI replies are spoken as they are written, and a lookup in the middle works", async () => {
  process.env.OPENAI_API_KEY = "k"; const real = globalThis.fetch; let round = 0;
  const sse = (chunks: object[]) => new Response(new ReadableStream({ async start(c) { const raw = new TextEncoder().encode(chunks.map((x) => `data: ${JSON.stringify({ choices: [{ delta: x }] })}\n\n`).join("") + "data: [DONE]\n\n"); for (let i = 0; i < raw.length; i += 37) { c.enqueue(raw.slice(i, i + 37)); await wait(3); } c.close(); } }), { headers: { "content-type": "text/event-stream" } });
  globalThis.fetch = (async (u: string, i: RequestInit) => { const b = JSON.parse(String(i.body)); if (!b.stream) return Response.json({ choices: [{ message: { content: '{"summary":"s","sentiment":"neutral"}' } }] }); const name = b.tools[0].function.name as string, know = b.tools.find((t: { function: { name: string } }) => /knowledge|search/.test(t.function.name))?.function.name ?? name; return round++ ? sse([{ content: "The fee is ₹600" }, { content: ". Shall I book?" }]) : sse([{ content: "Let me check." }, { tool_calls: [{ index: 0, id: "1", function: { name: know, arguments: '{"que' } }] }, { tool_calls: [{ index: 0, function: { arguments: 'ry":"fees"}' } }] }]); }) as typeof fetch;
  try {
    const c = await calls.startCall({ agentId: 1, channel: "browser", lang: "en" }), parts: string[] = []; const r = await calls.processTurn(c.callId, "fees?", { onText: (p) => parts.push(p) });
    assert.equal(r.text, "Let me check. The fee is ₹600. Shall I book?"); assert.equal(parts.join(""), r.text); assert.ok(parts.length > 2); await calls.endCall(c.callId); await wait(50);
    globalThis.fetch = (async () => { throw new Error("down"); }) as typeof fetch; const d = await calls.startCall({ agentId: 1, channel: "browser", lang: "en" }); assert.ok((await calls.processTurn(d.callId, "What are the consultation fees?")).text.length > 5, "falls back to the script");
  } finally { globalThis.fetch = real; delete process.env.OPENAI_API_KEY; }
});
