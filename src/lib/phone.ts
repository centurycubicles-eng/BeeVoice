import { Desk } from "./actions-desk";
import { mayAnswer } from "./billing";
import { endCall, startCall } from "./calls";
import { listAgents, one } from "./db";
import { firstLanguage, phrase } from "./languages";
import type { Call, Lang } from "./types";

/** 0804…, 91804… and +91804… are the same Indian number. */
export const samePhone = (a: string, b: string) => { const n = (s: string) => { const d = s.replace(/\D/g, ""); return d.replace(/^(?:0091|91|0)(?=\d{10}$)/, ""); }; return !!n(a) && n(a) === n(b); };
export const sarvamReady = () => !!process.env.SARVAM_API_KEY;
export const exotelReady = () => !!(sarvamReady() && process.env.EXOTEL_STREAM_KEY && process.env.PUBLIC_URL);
export const knowlarityReady = () => !!(sarvamReady() && process.env.KNOWLARITY_STREAM_KEY && process.env.PUBLIC_URL);

export type Answered = { call: Call; text: string; lang: Lang; blocked: false | "transferred" | "completed"; again: boolean };
/** Finds the receptionist for a dialled number and opens the call. Returns null when no receptionist has that number. */
export async function answerPhone(o: { to: string; from: string; externalId: string; provider: string }): Promise<Answered | null> {
  const agent = (await listAgents()).find((a) => a.published?.phoneNumber && samePhone(a.published.phoneNumber, o.to));
  if (!agent) return null;
  const old = await one<Call>("SELECT * FROM calls WHERE external_id = ?", o.externalId);
  if (old) return { call: old, text: "", lang: old.language, blocked: false, again: true };
  const from = o.from.replace(/[^\d+]/g, ""), local = from.replace(/^(?:\+?91|0)(?=[6-9]\d{9}$)/, ""), phone = /^[6-9]\d{9}$/.test(local) ? "+91" + local : /^\+\d{8,15}$/.test(from) ? from : "";
  const c = await startCall({ agentId: agent.id, channel: "phone", externalId: o.externalId, provider: o.provider, phone }), row = async () => (await one<Call>("SELECT * FROM calls WHERE id = ?", c.callId))!;
  if (await mayAnswer(agent.brand_id)) return { call: await row(), text: c.text, lang: c.lang, blocked: false, again: false };
  const how = (await new Desk(c.callId, agent.id, c.cfg).transfer("Monthly minutes are used up")) ? "transferred" : "completed";
  await endCall(c.callId, how);
  const l = firstLanguage(c.cfg);
  return { call: await row(), text: how === "transferred" ? phrase(l, "connect") : l === "hi" || l === "hing" ? "अभी कॉल नहीं ली जा सकती। कृपया बाद में कॉल करें।" : "Sorry, we can't take this call right now. Please try again later.", lang: how === "transferred" || l === "hi" || l === "hing" ? l : "en", blocked: how, again: false };
}
