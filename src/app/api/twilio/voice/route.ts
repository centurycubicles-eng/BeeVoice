import { answerPhone } from "@/lib/phone";
import { dialXml, listenXml, liveVoiceOn, readTwilio, relayXml, sayXml, xml } from "@/lib/twilio";
import type { AgentConfig } from "@/lib/types";

export async function POST(req: Request) {
  const p = await readTwilio(req, "/api/twilio/voice");
  if (!p) return new Response("Forbidden", { status: 403 });
  const a = await answerPhone({ to: p.To ?? "", from: p.From ?? "", externalId: p.CallSid, provider: "twilio" });
  if (!a) return xml(sayXml("This number is not set up yet. Goodbye.", "en") + "<Hangup/>");
  if (a.again) return xml('<Redirect method="POST">/api/twilio/turn</Redirect>');
  const cfg = JSON.parse(a.call.config) as AgentConfig;
  if (a.blocked) return xml(sayXml(a.text, a.lang, cfg.voice) + (a.blocked === "transferred" ? dialXml(cfg.transferNumber) : "<Hangup/>"));
  return xml(liveVoiceOn() ? relayXml(a.text, a.lang, cfg) : listenXml(a.text, a.lang, cfg.voice));
}
