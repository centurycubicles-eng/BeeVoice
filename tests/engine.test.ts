process.env.BEEVOICE_DB = ":memory:"; process.env.BEEVOICE_NO_SAMPLES = "1"; delete process.env.OPENAI_API_KEY;
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { all, getAgent, one, run, saveDraft } from "../src/lib/db";
import { getCall, getTurns, processTurn, startCall, endCall, closeStaleCalls } from "../src/lib/calls";
import { parseDate, parseName, parsePhone, parseTime } from "../src/lib/lang";
import { searchKnowledge, addDocument } from "../src/lib/knowledge";
import { book } from "../src/lib/booking";
import { setNowForTests } from "../src/lib/time";
import type { Appointment, Lead, Message } from "../src/lib/types";

// Friday 25 December 2026, 10:10 IST
setNowForTests(new Date("2026-12-25T04:40:00Z"));
beforeEach(async () => { for (const t of ["messages", "appointments", "leads", "turns", "calls"]) await run(`DELETE FROM ${t}`); });

async function talk(agentId: number, lines: string[], opt: { draft?: boolean } = {}) {
  const { callId } = await startCall({ agentId, channel: "browser", ...opt });
  const out = []; for (const l of lines) out.push(await processTurn(callId, l));
  if (process.env.SHOW) for (const t of await getTurns(callId)) console.log(`  ${t.role.padEnd(6)} ${t.text}`);
  return { callId, out, last: out[out.length - 1] };
}

test("dates", () => {
  assert.equal(parseDate("tomorrow please"), "2026-12-26"); assert.equal(parseDate("कल सुबह"), "2026-12-26"); assert.equal(parseDate("parso"), "2026-12-27");
  assert.equal(parseDate("on Monday"), "2026-12-28"); assert.equal(parseDate("5 January"), "2027-01-05"); assert.equal(parseDate("28th"), "2026-12-28");
  assert.equal(parseDate("5 तारीख"), "2027-01-05"); assert.equal(parseDate("सोमवार"), "2026-12-28"); assert.equal(parseDate("31 February"), null);
});
test("times", () => {
  assert.equal(parseTime("5 pm", "09:00"), "17:00"); assert.equal(parseTime("5pm", "09:00"), "17:00"); assert.equal(parseTime("shaam 5 baje", "09:00"), "17:00");
  assert.equal(parseTime("ग्यारह बजे", "09:00"), "11:00"); assert.equal(parseTime("10:30", "09:00"), "10:30"); assert.equal(parseTime("at 3", "09:00"), "15:00");
  assert.equal(parseTime("3 bhk", "09:00"), null); assert.equal(parseTime("eleven", "09:00", true), "11:00"); assert.equal(parseTime("सुबह 10:30 बजे", "09:00"), "10:30");
});
test("phones and names", () => {
  assert.equal(parsePhone("98765 43210"), "+919876543210"); assert.equal(parsePhone("+91 98765 43210"), "+919876543210");
  assert.equal(parsePhone("nine eight seven six five four three two one zero"), "+919876543210"); assert.equal(parsePhone("९८७६५४३२१०"), "+919876543210");
  assert.equal(parsePhone("my number is 9 double 8 7 6 5 4 3 2 1"), "+919887654321"); assert.equal(parsePhone("12345"), null);
  assert.equal(parseName("My name is ravi kumar"), "Ravi Kumar"); assert.equal(parseName("mera naam Priya hai"), "Priya"); assert.equal(parseName("मेरा नाम सुनीता है"), "सुनीता"); assert.equal(parseName("yes"), null);
});
test("knowledge search works across languages", async () => {
  assert.match((await searchKnowledge(1, "consultation fee kitni hai"))[0].answer, /₹500/);
  assert.match((await searchKnowledge(1, "क्लिनिक का समय क्या है"))[0].answer, /9 AM/);
  assert.equal((await searchKnowledge(1, "do you sell bicycles")).filter((h) => h.score > 0.45).length, 0);
});
test("English booking end to end", async () => {
  const { callId, out, last } = await talk(1, ["I want to book an appointment with a cardiologist", "tomorrow at 11 am", "Ravi Kumar", "98765 43210", "yes please", "no thanks"]);
  const a = (await one<Appointment>("SELECT * FROM appointments"))!;
  assert.deepEqual([a.name, a.phone, a.resource, a.starts_at], ["Ravi Kumar", "+919876543210", "Dr. Arvind Rao", "2026-12-26 11:00"]);
  assert.match(out[4].text, /confirmed/); assert.equal(last.ended, "completed");
  assert.equal((await getCall(callId))!.outcome, "booked"); assert.equal((await one<Message>("SELECT * FROM messages"))!.status, "simulated");
  assert.equal((await one<Lead>("SELECT * FROM leads"))!.score, "hot");
});
test("Hindi booking replies in Hindi", async () => {
  const { out } = await talk(1, ["मुझे डॉक्टर मीरा से अपॉइंटमेंट चाहिए", "सोमवार सुबह ग्यारह बजे", "मेरा नाम सुनीता है", "नौ आठ सात छह पांच चार तीन दो एक शून्य", "हाँ"]);
  for (const o of out) assert.match(o.text, /[\u0900-\u097F]/);
  assert.equal((await one<Appointment>("SELECT * FROM appointments"))!.starts_at, "2026-12-28 11:00");
});
test("Hinglish booking, side question keeps its place", async () => {
  const { out } = await talk(1, ["kal bacche ke doctor ko dikhana hai", "fees kitni hai?", "shaam 5 baje", "Imran", "9876543210", "haan"]);
  assert.equal(out[0].lang, "hing"); assert.match(out[1].text, /₹500/); assert.match(out[1].text, /Dr\. Farah Khan/);
  assert.equal((await one<Appointment>("SELECT * FROM appointments"))!.starts_at, "2026-12-26 17:00");
});
test("Sunday is closed so the next open day is offered", async () => {
  const { last } = await talk(1, ["book Dr Meera Sethi on Sunday"]);
  assert.match(last.text, /nothing available/); assert.match(last.text, /28 December/);
});
test("a taken slot is refused and alternatives offered", async () => {
  await talk(1, ["book Dr Rao tomorrow at 11 am", "Ravi", "9876543210", "yes"]);
  const { last } = await talk(1, ["book Dr Rao tomorrow at 11 am"]);
  assert.match(last.text, /11:00 AM isn't available/);
  const r = await book((await getAgent(1))!.published!, { agentId: 1, callId: null, resource: "Dr. Arvind Rao", date: "2026-12-26", time: "11:00", name: "X", phone: "+919876543211" });
  assert.equal(r.ok, false); assert.equal((await all("SELECT * FROM appointments")).length, 1);
});
test("cancel needs a matching name; reschedule replaces", async () => {
  await talk(1, ["book Dr Rao tomorrow at 11 am", "Ravi", "9876543210", "yes"]);
  const wrong = await talk(1, ["cancel my appointment", "Someone", "9876543210"]);
  assert.match(wrong.last.text, /couldn't find/);
  await talk(1, ["I need to reschedule my appointment", "Ravi", "9876543210", "Monday 2 pm", "yes"]);
  assert.deepEqual((await all<Appointment>("SELECT * FROM appointments ORDER BY id")).map((a) => [a.starts_at, a.status]), [["2026-12-26 11:00", "cancelled"], ["2026-12-28 14:00", "booked"]]);
  const c = await talk(1, ["cancel my appointment", "Ravi", "9876543210", "yes"]);
  assert.match(c.last.text, /cancelled/); assert.equal((await all("SELECT * FROM appointments WHERE status='booked'")).length, 0);
});
test("real estate lead is qualified, then books a visit", async () => {
  await talk(2, ["I am looking for a 3 BHK in sector 82", "around 1.2 crore", "Deepak", "9876501234", "yes", "Northline Greens", "Sunday at 12 pm", "yes"]);
  const l = (await one<Lead>("SELECT * FROM leads"))!;
  assert.match(l.requirement, /3 BHK, 1.2 crore, sector 82/); assert.equal(l.score, "hot"); assert.equal((await all("SELECT * FROM leads")).length, 1);
  assert.equal((await one<Appointment>("SELECT * FROM appointments"))!.starts_at, "2026-12-27 12:00");
});
test("education enquiry", async () => {
  const { out } = await talk(3, ["What is the fee for MBA?", "no", "I want admission in MBA", "graduation", "Pooja", "9876501234"]);
  assert.match(out[0].text, /1,60,000/); assert.equal((await one<Lead>("SELECT * FROM leads"))!.requirement, "MBA, graduation");
});
test("emergency gives 112 and 108, and never books", async () => {
  const { last } = await talk(1, ["mere papa ko seene mein dard hai"]);
  assert.match(last.text, /112/); assert.match(last.text, /108/); assert.equal(last.ended, null);
});
test("transfer happens only when a staff number is set", async () => {
  const no = await talk(1, ["I want to talk to someone", "Ravi", "9876543210"]);
  assert.equal(no.out[0].ended, null); assert.match((await one<Lead>("SELECT * FROM leads"))!.requirement, /Call back/);
  const a = (await getAgent(1))!; await saveDraft(1, { ...a.draft, transferNumber: "+911140000000" });
  const yes = await talk(1, ["I want to talk to someone"], { draft: true });
  assert.equal(yes.last.ended, "transferred"); assert.equal((await getCall(yes.callId))!.status, "transferred");
  await saveDraft(1, a.draft);
});
test("unknown facts lead to a call back, not a guess", async () => {
  const { out } = await talk(1, ["do you do knee replacement surgery", "yes", "Lata", "9876543210"]);
  assert.match(out[0].text, /don't have confirmed/); assert.match((await one<Lead>("SELECT * FROM leads"))!.requirement, /knee replacement/);
});
test("uploaded documents are searchable", async () => {
  await addDocument(1, "Vaccines", "text", "", "Vaccination drive runs every Wednesday. The flu vaccine costs ₹1,200 for adults.\n\nVisitors must wear masks in the ward.");
  assert.match((await searchKnowledge(1, "flu vaccine price"))[0].answer, /1,200/);
  await run("DELETE FROM knowledge WHERE title = 'Vaccines'"); assert.equal((await searchKnowledge(1, "flu vaccine")).filter((h) => h.score > .45).length, 0);
});
test("hang-up writes a summary and blocks further turns", async () => {
  const { callId } = await talk(1, ["this is the worst service"]);
  await endCall(callId); assert.equal((await getCall(callId))!.sentiment, "negative"); await assert.rejects(processTurn(callId, "hello"), /ended/);
});
test("abandoned calls close themselves, active ones stay open", async () => {
  const { callId } = await talk(1, ["hello"]);
  await closeStaleCalls(); assert.equal((await getCall(callId))!.status, "live");
  setNowForTests(new Date("2026-12-25T05:40:00Z")); await closeStaleCalls(); setNowForTests(new Date("2026-12-25T04:40:00Z"));
  assert.equal((await getCall(callId))!.status, "completed"); assert.equal((await getCall(callId))!.duration, 0);
});
