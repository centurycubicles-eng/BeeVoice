import { one, run } from "@/lib/db";
import { phrase } from "@/lib/languages";
import { dialXml, listenXml, readTwilio, sayXml, stopTwilioRecording, xml } from "@/lib/twilio";
import type { AgentConfig, Call } from "@/lib/types";

/** Runs when the live voice connection closes: transfer, hang up, or carry on in the simpler mode if the connection failed. */
export async function POST(req: Request) {
  const p = await readTwilio(req, "/api/twilio/after");
  if (!p) return new Response("Forbidden", { status: 403 });
  const call = await one<Call>("SELECT * FROM calls WHERE external_id = ?", p.CallSid);
  if (!call || p.CallStatus === "completed") return xml("<Hangup/>");
  const cfg = JSON.parse(call.config) as AgentConfig;
  let bye = "";
  try { const h = JSON.parse(p.HandoffData || "{}"); if (h.say) bye = sayXml(h.say, h.lang, cfg.voice); } catch { /* nothing to say */ }
  if (call.status === "transferred" && cfg.transferNumber) { await stopTwilioRecording(call); return xml(bye + dialXml(cfg.transferNumber)); }
  if (call.status !== "live") return xml(bye + "<Hangup/>");
  await run("UPDATE calls SET provider = 'twilio-simple' WHERE id = ?", call.id);
  return xml(listenXml(phrase(call.language, "silent"), call.language, cfg.voice));
}
