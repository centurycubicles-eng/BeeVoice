import type { Desk } from "./actions-desk";
import { findBooking, slotsFor, suggest } from "./booking";
import { all } from "./db";
import { searchKnowledge } from "./knowledge";
import { parsePhone } from "./lang";
import { langName, languagesOf } from "./languages";
import type { Lang, Turn } from "./types";
import { istString, today, weekday } from "./time";

export const aiReady = () => !!process.env.OPENAI_API_KEY;
export const aiModel = () => process.env.OPENAI_MODEL || "gpt-4.1-mini";

type Msg = { role: string; content: string | null; tool_calls?: { id: string; type: string; function: { name: string; arguments: string } }[]; tool_call_id?: string };

async function chat(messages: Msg[], extra: object, ms = 12_000, onText?: (piece: string) => void) {
  const res = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(Math.max(1, ms)),
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: aiModel(), messages, ...extra, ...(onText ? { stream: true } : {}) }),
  });
  if (!res.ok) throw new Error(`AI provider returned ${res.status}`);
  if (!onText || !res.headers.get("content-type")?.includes("event-stream")) {
    const m = (await res.json()).choices[0].message as Msg;
    if (onText && m.content) onText(m.content);
    return m;
  }
  // Read the reply as it is written, so speaking can start with the first words.
  const m: Msg = { role: "assistant", content: "" }, calls: NonNullable<Msg["tool_calls"]> = [];
  const read = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await read.read();
    rest += value ?? "";
    const rows = rest.split("\n"); rest = done ? "" : rows.pop()!;
    for (const row of rows) {
      const data = row.startsWith("data:") ? row.slice(5).trim() : "";
      if (!data || data === "[DONE]") continue;
      const d = JSON.parse(data).choices?.[0]?.delta;
      if (d?.content) { m.content += d.content; onText(d.content); }
      for (const t of d?.tool_calls ?? []) {
        const c = (calls[t.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (t.id) c.id = t.id;
        c.function.name += t.function?.name ?? ""; c.function.arguments += t.function?.arguments ?? "";
      }
    }
    if (done) break;
  }
  if (calls.length) m.tool_calls = calls.filter(Boolean);
  return m;
}

const str = (description: string) => ({ type: "string", description });
const fn = (name: string, description: string, properties: Record<string, object>, required = Object.keys(properties)) =>
  ({ type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } });
const TOOLS = [
  fn("search_knowledge", "Look up approved business facts. Required before stating any fact about the business.", { query: str("Search words in English") }),
  fn("find_slots", "List open times for one resource on one date.", { resource: str("Exact resource name"), date: str("YYYY-MM-DD") }),
  fn("book", "Book after the caller has confirmed resource, date, time, name and phone.", { resource: str("Exact resource name"), date: str("YYYY-MM-DD"), time: str("24-hour HH:MM"), name: str("Caller name"), phone: str("Caller mobile number") }),
  fn("cancel_booking", "Cancel an upcoming booking after the caller confirms.", { name: str("Name on the booking"), phone: str("Phone on the booking") }),
  fn("save_lead", "Save an enquiry or a call-back request once you have name and phone.", { name: str("Name"), phone: str("Phone"), requirement: str("Short English summary of the need"), score: { type: "string", enum: ["hot", "warm", "cold"] } }),
  fn("transfer_to_human", "Transfer the call to staff.", { reason: str("Short English reason") }),
  fn("end_call", "End the call after saying goodbye.", {}),
];

export async function llmTurn(desk: Desk, lang: Lang, onText?: (piece: string) => void): Promise<string> {
  const c = desk.cfg, days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const system = `You are ${c.agentName}, the AI receptionist for ${c.businessName}, speaking on a phone call. Tone: ${c.tone}. Persona voice: ${c.voice}.
Current time in India: ${istString()} (${days[weekday(today())]}).
You can speak ${languagesOf(c).map((l) => (l === "hing" ? "Hinglish (Latin script)" : langName(l))).join(", ")}. Reply in the language the caller uses, in that language's own script, and switch when they switch. Their last message looks like ${langName(lang)}.
Say one or two short spoken sentences and ask one question at a time. No lists, markdown or emoji.
Bookings are for a ${c.bookingNoun}. Resources: ${c.resources.map((r) => `${r.name} (${r.detail})`).join("; ") || "none"}.
Open ${c.openDays.map((d) => days[d]).join(", ")}, ${c.openTime} to ${c.closeTime}.
Lead questions to cover for sales enquiries: ${c.questions.map((q) => q.en).join(" ") || "none"}
State business facts only from search_knowledge. If it has no answer, say so and offer a call back.
Repeat the booking details and get a clear yes before calling book or cancel_booking. Never say something is booked, cancelled, saved or transferred unless the tool returned ok.
Never claim to be human.
Business instructions: ${c.instructions}`;
  const history = (await all<Turn>("SELECT * FROM turns WHERE call_id = ? AND role != 'action' ORDER BY id", desk.callId)).slice(-30);
  const messages: Msg[] = [{ role: "system", content: system }, ...history.map((t) => ({ role: t.role === "caller" ? "user" : "assistant", content: t.role === "staff" ? `(A staff member said:) ${t.text}` : t.text }))];
  const deadline = Date.now() + 11_000; // Twilio gives up on a webhook after 15 seconds
  let said = "", m0 = false; // words already spoken before looking something up
  for (let i = 0; i < 6; i++) {
    const m = await chat(messages, { tools: TOOLS, max_completion_tokens: 600 }, deadline - Date.now(), onText && ((p) => onText(said && !said.endsWith(" ") && m0 ? (m0 = false, " " + p) : p)));
    if (!m.tool_calls?.length) { const text = `${said} ${m.content ?? ""}`.trim(); if (!text) throw new Error("AI provider returned an empty reply"); return text; }
    if (onText && m.content) { said = `${said} ${m.content}`.trim(); m0 = true; }
    messages.push(m);
    for (const t of m.tool_calls) {
      let out: unknown;
      try { out = await callTool(desk, t.function.name, JSON.parse(t.function.arguments || "{}")); } catch (e) { out = { ok: false, error: (e as Error).message }; }
      messages.push({ role: "tool", tool_call_id: t.id, content: JSON.stringify(out) });
    }
  }
  throw new Error("AI provider used too many steps");
}

async function callTool(desk: Desk, name: string, a: Record<string, string>): Promise<unknown> {
  const phone = a.phone !== undefined ? parsePhone(a.phone) : null;
  if (a.phone !== undefined && !phone) return { ok: false, error: "Phone number is not valid. Ask again." };
  switch (name) {
    case "search_knowledge": {
      const hits = await searchKnowledge(desk.agentId, a.query);
      if (hits[0]) await desk.answered(hits[0].title);
      return { ok: true, results: hits.map((h) => h.answer) };
    }
    case "find_slots": {
      const s = await slotsFor(desk.agentId, desk.cfg, a.resource, a.date);
      return { ok: true, open: s, suggested: suggest(s) };
    }
    case "book": return a.name?.trim() ? desk.book({ resource: a.resource, date: a.date, time: a.time, name: a.name.trim(), phone: phone! }) : { ok: false, error: "Name is missing" };
    case "cancel_booking": {
      const b = await findBooking(desk.agentId, phone!, a.name);
      return b ? { ok: await desk.cancel(b.id) } : { ok: false, error: "No upcoming booking matches that name and phone" };
    }
    case "save_lead": await desk.saveLead({ name: a.name, phone: phone!, requirement: a.requirement, score: (["hot", "warm", "cold"] as const).find((s) => s === a.score) ?? "warm" }); return { ok: true };
    case "transfer_to_human": return (await desk.transfer(a.reason)) ? { ok: true } : { ok: false, error: "No staff number is set. Offer a call back." };
    case "end_call": desk.hangup(); return { ok: true };
    default: return { ok: false, error: "Unknown tool" };
  }
}

export async function llmSummary(turns: Turn[]): Promise<{ summary: string; sentiment: string }> {
  const m = await chat([
    { role: "system", content: 'Summarise this receptionist call for staff in at most two plain English sentences, including any follow-up needed. Return JSON: {"summary": string, "sentiment": "positive" | "neutral" | "negative"}.' },
    { role: "user", content: turns.map((t) => `${t.role}: ${t.text}`).join("\n") },
  ], { response_format: { type: "json_object" }, max_completion_tokens: 300 });
  const j = JSON.parse(m.content || "{}");
  if (typeof j.summary !== "string") throw new Error("No summary");
  return { summary: j.summary, sentiment: ["positive", "negative"].includes(j.sentiment) ? j.sentiment : "neutral" };
}
