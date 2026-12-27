process.env.BEEVOICE_DB = ":memory:"; process.env.BEEVOICE_NO_SAMPLES = "1";
process.env.OPENAI_API_KEY = "test-key"; process.env.TWILIO_AUTH_TOKEN = "test-token"; process.env.PUBLIC_URL = "https://calls.example.test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { all, getAgent, one, saveDraft, publish } from "../src/lib/db";
import { getTurns, processTurn, startCall } from "../src/lib/calls";
import { setNowForTests } from "../src/lib/time";
import { POST as voice } from "../src/app/api/twilio/voice/route";
import { POST as turn } from "../src/app/api/twilio/turn/route";
import type { Appointment } from "../src/lib/types";
setNowForTests(new Date("2026-12-25T04:40:00Z"));

const script: unknown[] = []; const seen: { messages: { role: string; content: string }[] }[] = [];
globalThis.fetch = (async (_u: string, init: RequestInit) => {
  seen.push(JSON.parse(String(init.body)));
  const m = script.shift();
  return m ? Response.json({ choices: [{ message: m }] }) : new Response("down", { status: 500 });
}) as typeof fetch;
const call = (name: string, args: object) => ({ role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: { name, arguments: JSON.stringify(args) } }] });

test("AI replies can use the desk tools", async () => {
  const { callId } = await startCall({ agentId: 1, channel: "browser" });
  script.push(call("book", { resource: "Dr. Arvind Rao", date: "2026-12-26", time: "11:00", name: "Ravi", phone: "9876543210" }), { role: "assistant", content: "You're booked." });
  assert.equal((await processTurn(callId, "yes, book it")).text, "You're booked.");
  assert.equal((await one<Appointment>("SELECT * FROM appointments"))!.phone, "+919876543210");
  assert.match(seen[1].messages.at(-1)!.content, /"ok":true/);
});
test("AI cannot book an invalid slot", async () => {
  const { callId } = await startCall({ agentId: 1, channel: "browser" });
  script.push(call("book", { resource: "Dr. Arvind Rao", date: "2026-12-27", time: "03:00", name: "X", phone: "9876543210" }), { role: "assistant", content: "That time is not open." });
  await processTurn(callId, "book 3am"); assert.equal((await all("SELECT * FROM appointments")).length, 1);
});
test("falls back to the scripted reply when the AI provider is down", async () => {
  const { callId } = await startCall({ agentId: 1, channel: "browser" });
  assert.match((await processTurn(callId, "what are the consultation fees")).text, /₹500/);
});

const hook = (path: string, p: Record<string, string>, bad = false) => {
  const url = "https://calls.example.test" + path;
  const sig = crypto.createHmac("sha1", bad ? "wrong" : "test-token").update(url + Object.keys(p).sort().map((k) => k + p[k]).join("")).digest("base64");
  return new Request(url, { method: "POST", headers: { "x-twilio-signature": sig, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(p) });
};
test("phone webhook: signature, greeting, turn, transfer", async () => {
  const a = (await getAgent(1))!; await saveDraft(1, { ...a.draft, phoneNumber: "+918000000000", transferNumber: "+911140000000" }); await publish(1);
  const p = { CallSid: "CA1", From: "+919876543210", To: "+918000000000" };
  assert.equal((await voice(hook("/api/twilio/voice", p, true))).status, 403);
  assert.match(await (await voice(hook("/api/twilio/voice", p))).text(), /<Gather[^>]*><Say[^>]*>Hello, thank you for calling Aarogya/);
  assert.match(await (await turn(hook("/api/twilio/turn", { ...p, SpeechResult: "what are the consultation fees" }))).text(), /₹500[\s\S]*<\/Gather>/);
  assert.match(await (await turn(hook("/api/twilio/turn", { ...p, SpeechResult: "I want to talk to someone" }))).text(), /<Dial>\+911140000000<\/Dial>/);
  const id = (await one<{ id: number }>("SELECT id FROM calls WHERE external_id = 'CA1'"))!.id;
  assert.ok((await getTurns(id)).length >= 5);
  assert.match(await (await voice(hook("/api/twilio/voice", { ...p, CallSid: "CA2", To: "+910000000000" }))).text(), /not set up/);
});
