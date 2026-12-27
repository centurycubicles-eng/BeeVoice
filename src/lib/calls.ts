import { Desk } from "./actions-desk";
import { all, getAgent, iso, one, run } from "./db";
import { detectLang, hasAny } from "./lang";
import { firstLanguage, isRegional, languagesOf, phrase, welcome } from "./languages";
import { aiReady, llmSummary, llmTurn } from "./llm";
import { takeMessage } from "./message-taker";
import { deleteOldRecordings } from "./recordings";
import { newState, rulesTurn, type State } from "./rules";
import { onCallEnded } from "./sync";
import { now } from "./time";
import type { AgentConfig, Call, Lang, Turn } from "./types";

export const getCall = (id: number) => one<Call>("SELECT * FROM calls WHERE id = ?", id);
export const getTurns = (id: number, after = 0) => all<Turn>("SELECT * FROM turns WHERE call_id = ? AND id > ? ORDER BY id", id, after);

export async function startCall(o: { agentId: number; channel: "browser" | "phone"; draft?: boolean; lang?: Lang; phone?: string; externalId?: string; provider?: string }) {
  const a = await getAgent(o.agentId), cfg = o.draft ? a?.draft : a?.published;
  if (!a || !cfg) throw new Error("This agent is not published yet");
  const lang: Lang = o.lang && languagesOf(cfg).includes(o.lang) ? o.lang : firstLanguage(cfg);
  const id = (await run("INSERT INTO calls (agent_id, channel, external_id, caller_phone, language, started_at, config, state, provider) VALUES (?,?,?,?,?,?,?,?,?)",
    a.id, o.channel, o.externalId ?? null, o.phone ?? "", lang, iso(), JSON.stringify(cfg), JSON.stringify(newState(lang, o.phone)), o.provider ?? "")).lastInsertRowid;
  const text = welcome(cfg, lang);
  await add(id, "agent", text);
  return { callId: id, text, lang, cfg };
}
const add = async (id: number, role: Turn["role"], text: string) => (await run("INSERT INTO turns (call_id, role, text, created_at) VALUES (?,?,?,?)", id, role, text, iso())).lastInsertRowid;

// ---- staff taking over ----
const HANDS_ON = 45_000;
/** A takeover lapses when the staff member's screen has been gone for a while, so a caller is never left with nobody. */
export const isTaken = async (id: number) => { const c = await getCall(id); return !!c?.taken_by && !!c.taken_seen && +now() - +new Date(c.taken_seen) < HANDS_ON; };
/** Phone connections register here, so a staff member's typed words can be spoken to the caller. Shared by the pages and the phone server. */
export type LiveLine = { staff(text: string, lang: Lang): void; hush(): void; finish(how: "completed" | "transferred"): void };
const shared = globalThis as unknown as { __bvLines?: Map<number, LiveLine>; __bvBusy?: Set<number> };
export const lines = (shared.__bvLines ??= new Map<number, LiveLine>());
const busy = (shared.__bvBusy ??= new Set<number>());

export async function takeOver(id: number, user: { id: number; name: string }) {
  const c = await getCall(id);
  if (c?.status !== "live") throw new Error("This call has ended.");
  if (c.channel === "phone" && !lines.has(id)) throw new Error("This call isn't on a live voice connection, so it can't be taken over.");
  const taken = await isTaken(id);
  if (taken && c.taken_by !== user.id) throw new Error("Someone else has already taken over this call.");
  if (taken) return;
  await run("UPDATE calls SET taken_by = ?, taken_seen = ? WHERE id = ?", user.id, iso(), id);
  await run("INSERT INTO turns (call_id, role, text, kind, created_at) VALUES (?,'action',?,'staff',?)", id, `${user.name} took over`, iso());
  lines.get(id)?.hush();
}
export async function handBack(id: number, name: string) {
  if (!(await run("UPDATE calls SET taken_by = NULL, taken_seen = NULL WHERE id = ? AND taken_by IS NOT NULL", id)).changes) return;
  await run("INSERT INTO turns (call_id, role, text, kind, created_at) VALUES (?,'action',?,'staff',?)", id, `${name} handed the call back`, iso());
}
export async function staffSay(id: number, userId: number, text: string) {
  const c = await getCall(id);
  if (c?.status !== "live") throw new Error("This call has ended.");
  if (c.taken_by !== userId || !(await isTaken(id))) throw new Error("Take over the call first.");
  await add(id, "staff", text);
  lines.get(id)?.staff(text, detectLang(text, c.language, languagesOf(JSON.parse(c.config))));
}
/** Sends the caller to the staff phone number. */
export async function staffTransfer(id: number, name: string) {
  const c = await getCall(id);
  if (c?.status !== "live") throw new Error("This call has ended.");
  const cfg = JSON.parse(c.config) as AgentConfig, line = lines.get(id);
  if (!line) throw new Error("Only a live phone call can be sent to a phone.");
  if (!(await new Desk(id, c.agent_id, cfg).transfer(`${name} sent the call to a phone`))) throw new Error("Add a staff number for transfers in this receptionist's setup first.");
  await endCall(id, "transferred");
  line.finish("transferred");
}

// ---- answering ----
export type TurnOptions = { heard?: string; onText?: (piece: string, lang: Lang) => void; stale?: () => boolean };
export async function processTurn(callId: number, input: string, opt: TurnOptions = {}) {
  const call = await getCall(callId);
  if (!call) throw new Error("Call not found");
  if (call.status !== "live") throw new Error("This call has ended");
  if (busy.has(callId)) throw new Error("Still answering the last message");
  busy.add(callId);
  try {
    const cfg = JSON.parse(call.config) as AgentConfig, st = JSON.parse(call.state) as State, before = st.lang;
    const desk = new Desk(callId, call.agent_id, cfg), lang = detectLang(input, st.lang, languagesOf(cfg), opt.heard);
    await add(callId, "caller", input);
    const quiet = { text: "", lang, actions: desk.log, ended: null, transferNumber: "", held: true };
    if (await isTaken(callId)) { await run("UPDATE calls SET language = ? WHERE id = ?", lang, callId); return quiet; }
    const scripted = async () => { st.lang = lang; return !isRegional(lang) ? rulesTurn(desk, st, input) : takeMessage(desk, st, lang, input); };
    let text: string, spoken = "";
    if (aiReady()) {
      try {
        text = await llmTurn(desk, lang, opt.onText && ((piece) => { spoken += piece; opt.onText!(piece, lang); }));
        st.lang = lang;
      } catch (e) {
        console.error("AI turn failed, using scripted reply:", (e as Error).message);
        // If the AI already acted before failing, do not act a second time on the same sentence.
        const acted = desk.log.some((l) => l.kind !== "knowledge");
        st.lang = lang;
        text = spoken || (acted ? phrase(lang, "noted") : await scripted());
      }
    } else text = await scripted();
    await run("UPDATE calls SET state = ?, language = ? WHERE id = ?", JSON.stringify(st), st.lang, callId);
    // Someone may have taken over while the reply was being written, or the caller may have carried on talking.
    // A reply that reports something done is always given.
    const acted = desk.ended || desk.log.some((l) => l.kind !== "knowledge");
    if (!acted && !spoken && ((await isTaken(callId)) || opt.stale?.())) return quiet;
    await add(callId, "agent", text);
    if (desk.ended) await endCall(callId, desk.ended);
    return { text, lang: st.lang, actions: desk.log, ended: desk.ended, transferNumber: desk.ended === "transferred" ? cfg.transferNumber : "", held: false, switched: st.lang !== before };
  } finally { busy.delete(callId); }
}
/** The caller spoke over the receptionist: keep only what they actually heard. */
export async function cutShort(callId: number, heard: string) {
  const t = await one<Turn>("SELECT * FROM turns WHERE call_id = ? AND role = 'agent' ORDER BY id DESC LIMIT 1", callId);
  if (t && heard.length < t.text.length) await run("UPDATE turns SET text = ?, kind = 'cut' WHERE id = ?", `${heard.trim()}…`, t.id);
}

const NEG = "angry,upset,worst,bad,terrible,complaint,wrong,nobody,useless,frustrated,unhappy,disappointed,refund,bekaar,bekar,kharab,ganda,gussa,pareshan,शिकायत,बेकार,खराब,गुस्सा,परेशान";
const POS = "thanks,thank you,great,perfect,good,excellent,shukriya,dhanyavaad,badhiya,accha,धन्यवाद,शुक्रिया,बढ़िया,अच्छा";

export async function endCall(id: number, status: "completed" | "transferred" = "completed") {
  const c = await getCall(id);
  if (!c || c.status !== "live") return;
  const secs = Math.max(0, Math.round((+now() - +new Date(c.started_at)) / 1000));
  const turns = await getTurns(id), said = turns.filter((t) => t.role === "caller").map((t) => t.text);
  const sentiment = said.some((s) => hasAny(s, NEG)) ? "negative" : said.some((s) => hasAny(s, POS)) ? "positive" : "neutral";
  const did = turns.filter((t) => t.role === "action" && t.kind !== "whatsapp").map((t) => t.text);
  const summary = !said.length ? "The caller hung up without speaking." : `Caller said: “${said[0].slice(0, 140)}” ${did.length ? [...new Set(did)].join(". ") + "." : "No action was taken."}`;
  await run("UPDATE calls SET status = ?, ended_at = ?, duration = ?, summary = ?, sentiment = ?, taken_by = NULL, taken_seen = NULL WHERE id = ?", status, iso(), secs, summary, sentiment, id);
  await onCallEnded(id);
  if (aiReady() && said.length) {
    try {
      const s = await llmSummary(turns);
      await run("UPDATE calls SET summary = ?, sentiment = ? WHERE id = ?", s.summary, s.sentiment, id);
    } catch (e) {
      console.error("AI summary failed:", (e as Error).message);
    }
  }
}
/** Phone providers report the real end of a call, which is later than our part when staff picked up. */
export async function hangUp(id: number) { const l = lines.get(id); await endCall(id); l?.finish("completed"); }

/** Closes calls left open by a closed browser tab or a missed phone webhook. */
export async function closeStaleCalls() {
  await deleteOldRecordings();
  const cutoff = new Date(+now() - 30 * 60_000).toISOString();
  for (const c of await all<{ id: number; started_at: string }>("SELECT id, started_at FROM calls WHERE status = 'live' AND started_at < ? AND NOT EXISTS (SELECT 1 FROM turns t WHERE t.call_id = calls.id AND t.created_at > ?)", cutoff, cutoff)) {
    await endCall(c.id);
    // Count time up to the last thing said, not the idle time after it.
    const last = await one<{ at: string | null }>("SELECT MAX(created_at) at FROM turns WHERE call_id = ?", c.id);
    if (last?.at) {
      const secs = Math.max(0, Math.round((+new Date(last.at) - +new Date(c.started_at)) / 1000));
      await run("UPDATE calls SET ended_at = ?, duration = ? WHERE id = ?", last.at, secs, c.id);
    }
  }
}
