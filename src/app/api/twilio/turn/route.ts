import { waitUntil } from "@vercel/functions";
import { endCall, processTurn } from "@/lib/calls";
import { one, run } from "@/lib/db";
import { phrase } from "@/lib/languages";
import { dialXml, listenXml, readTwilio, sayXml, startTwilioRecording, stopTwilioRecording, xml } from "@/lib/twilio";
import type { AgentConfig, Call } from "@/lib/types";

export async function POST(req: Request) {
  const p = await readTwilio(req, "/api/twilio/turn");
  if (!p) return new Response("Forbidden", { status: 403 });
  const find = () => one<Call>("SELECT * FROM calls WHERE external_id = ?", p.CallSid), call = await find();
  if (!call || call.status !== "live") return xml("<Hangup/>");
  waitUntil(startTwilioRecording(call));
  const st = JSON.parse(call.state), { voice } = JSON.parse(call.config) as AgentConfig;
  if (!p.SpeechResult) {
    st.silent = (st.silent ?? 0) + 1;
    if (st.silent > 2) { await endCall(call.id); return xml(sayXml(phrase(call.language, "bye"), call.language, voice) + "<Hangup/>"); }
    await run("UPDATE calls SET state = ? WHERE id = ?", JSON.stringify(st), call.id);
    return xml(listenXml(phrase(call.language, "silent"), call.language, voice));
  }
  const r = await processTurn(call.id, p.SpeechResult.slice(0, 1000));
  if (r.ended === "transferred") { await stopTwilioRecording((await find())!); return xml(sayXml(r.text, r.lang, voice) + dialXml(r.transferNumber)); }
  return xml(r.ended ? sayXml(r.text, r.lang, voice) + "<Hangup/>" : listenXml(r.text, r.lang, voice));
}
