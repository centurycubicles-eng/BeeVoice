import crypto from "node:crypto";
import { one, run } from "./db";
import { languagesOf, speechCode } from "./languages";
import { baseUrl } from "./secrets";
import type { AgentConfig, Call, Lang } from "./types";

export const twilioReady = () => !!(process.env.TWILIO_AUTH_TOKEN && (process.env.PUBLIC_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL));
export const twilioUrl = (path: string) => baseUrl() + path;
export function twilioSigned(url: string, params: Record<string, string>, signature: string) {
  const want = crypto.createHmac("sha1", process.env.TWILIO_AUTH_TOKEN!).update(url + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest();
  const got = Buffer.from(signature, "base64");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
/** Reads a Twilio webhook and returns its fields only if the signature is genuine. */
export async function readTwilio(req: Request, path: string): Promise<Record<string, string> | null> {
  if (!twilioReady()) return null;
  const params = Object.fromEntries([...(await req.formData()).entries()].map(([k, v]) => [k, String(v)]));
  return twilioSigned(twilioUrl(path), params, req.headers.get("x-twilio-signature") ?? "") ? params : null;
}
const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const xml = (inner: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { headers: { "Content-Type": "text/xml" } });

/** Twilio has no Punjabi speech recognition, so Punjabi is left out on Twilio lines. */
export const onTwilio = (l: Lang): Lang => (l === "pa" ? "en" : l);
export const twilioVoice = (l: Lang, v: AgentConfig["voice"]) => `${speechCode(onTwilio(l))}-Chirp3-HD-${v === "male" ? "Orus" : "Kore"}`;
export const sayXml = (text: string, l: Lang, v: AgentConfig["voice"] = "female") => `<Say language="${speechCode(l)}" voice="${l === "pa" ? `Google.pa-IN-Standard-${v === "male" ? "B" : "A"}` : "Google." + twilioVoice(l, v)}">${esc(text)}</Say>`;
export const listenXml = (text: string, l: Lang, v?: AgentConfig["voice"]) =>
  `<Gather input="speech" speechTimeout="auto" language="${speechCode(onTwilio(l))}" action="/api/twilio/turn" method="POST">${sayXml(text, l, v)}</Gather>` +
  `<Redirect method="POST">/api/twilio/turn</Redirect>`;
export const dialXml = (n: string) => `<Dial>${esc(n)}</Dial>`;

/** Live voice: Twilio turns speech into text and back, and stops talking when the caller interrupts. */
export function relayXml(text: string, l: Lang, c: AgentConfig) {
  const lang = onTwilio(l), codes = [...new Set(languagesOf(c).map(onTwilio).map(speechCode))];
  const stt = (code: string) => (code === "en-IN" || code === "hi-IN" ? 'transcriptionProvider="Deepgram" speechModel="nova-3-general"' : 'transcriptionProvider="Google" speechModel="long"');
  const voice = (code: string) => `${code}-Chirp3-HD-${c.voice === "male" ? "Orus" : "Kore"}`;
  return `<Connect action="${esc(twilioUrl("/api/twilio/after"))}"><ConversationRelay url="${esc(twilioUrl("/voice/twilio").replace(/^http/, "ws"))}" welcomeGreeting="${esc(text)}" language="${speechCode(lang)}" interruptible="speech" interruptSensitivity="medium" hints="${esc(c.resources.map((r) => r.name).join(",").slice(0, 400))}">`
    + codes.map((code) => `<Language code="${code}" ttsProvider="Google" voice="${voice(code)}" ${stt(code)}/>`).join("") + "</ConversationRelay></Connect>";
}
/** Set by the phone server. Without it (or with TWILIO_LIVE=off) calls use the slower listen-then-answer mode. */
export const liveVoiceOn = () => process.env.TWILIO_LIVE !== "off" && !!(globalThis as { __bvPhone?: boolean }).__bvPhone;

const account = () => process.env.TWILIO_ACCOUNT_SID;
export const twilioAuth = () => "Basic " + Buffer.from(`${account()}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
const rest = (path: string, body: Record<string, string>) => fetch(`https://api.twilio.com/2010-04-01/Accounts/${account()}${path}`, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { Authorization: twilioAuth() }, body: new URLSearchParams(body) });
export async function startTwilioRecording(call: Call) {
  if (!account() || !twilioReady() || !(JSON.parse(call.config) as AgentConfig).record) return;
  if (!(await one("UPDATE calls SET recording = 'waiting' WHERE id = ? AND recording = '' RETURNING id", call.id))) return;
  try {
    const r = await rest(`/Calls/${call.external_id}/Recordings.json`, { RecordingChannels: "dual", RecordingStatusCallback: twilioUrl("/api/twilio/recording"), RecordingStatusCallbackEvent: "completed" });
    if (!r.ok) throw new Error(`Twilio answered ${r.status}`);
  } catch (e) { console.error("Recording did not start:", (e as Error).message); await run("UPDATE calls SET recording = 'failed' WHERE id = ?", call.id); }
}
/** The recording stops before staff join, because only the caller has been told about it. */
export async function stopTwilioRecording(call: Call) {
  if (call.recording === "waiting") await rest(`/Calls/${call.external_id}/Recordings/Twilio.CURRENT.json`, { Status: "stopped" }).catch(() => {});
}
