import type { Desk } from "./actions-desk";
import { REGIONAL } from "./languages";
import { norm, parseName, parsePhone, words } from "./lang";
import type { State } from "./rules";
import type { Regional } from "./types";

const includes = (text: string, list: string) => { const t = norm(text); return list.split(",").some((w) => t.includes(norm(w))); };

/** Without an AI connection, regional languages get a short, safe conversation: take a message, connect to staff, or point to emergency help. */
export async function takeMessage(desk: Desk, st: State, lang: Regional, input: string): Promise<string> {
  const p = REGIONAL[lang], ask = (pending: "m:name" | "m:phone") => { st.pending = pending; return pending === "m:name" ? p.askName : p.askPhone; };
  if (desk.cfg.emergencyKeywords && includes(input, p.urgent)) {
    await desk.flag("Possible emergency mentioned by caller");
    return p.emergency + ((await desk.transfer("Possible emergency")) ? " " + p.connect : "");
  }
  if (includes(input, p.person) && (await desk.transfer("Caller asked for a person"))) return p.connect;
  if (st.pending === "m:name") {
    const n = parseName(input.replace(/[.!?,।]+/g, " ").trim().replace(p.nameIs, "").replace(/\s+(आहे|છે|ਹੈ|ਹਾਂ|ആണ്)$/u, ""));
    if (!n) return `${p.again} ${ask("m:name")}`;
    st.slots.name = n;
  } else if (st.pending === "m:phone") {
    const n = parsePhone(input);
    if (!n) return `${p.again} ${ask("m:phone")}`;
    st.slots.phone = n;
  } else if (st.pending === "m:done") {
    if (words(input).length > 2 && !includes(input, p.done)) await desk.saveLead({ name: st.slots.name, phone: st.slots.phone, requirement: input.slice(0, 300), score: "warm" });
    desk.hangup();
    return p.bye;
  } else st.topic = input.slice(0, 300);
  if (!st.slots.name) return `${st.topic ? p.noted + " " : ""}${ask("m:name")}`;
  if (!st.slots.phone) return ask("m:phone");
  await desk.saveLead({ name: st.slots.name, phone: st.slots.phone, requirement: `Call back: ${st.topic ?? ""}`, score: "warm" });
  st.pending = "m:done";
  return p.saved.replace("{n}", st.slots.name);
}
