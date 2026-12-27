import type { WebSocket } from "ws";
import { endCall, getCall } from "../lib/calls";
import { one } from "../lib/db";
import { speechCode } from "../lib/languages";
import { onTwilio, startTwilioRecording } from "../lib/twilio";
import type { Call, Lang } from "../lib/types";
import { Conversation, type Voice } from "./conversation";

/** Twilio Conversation Relay: text in, text out. */
export function twilioLine(ws: WebSocket) {
  let talk: Conversation | null = null, id = 0, spoken = 0;
  const send = (m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const voice: Voice = {
    speak(text, lang, last) { spoken += text.length; send({ type: "text", token: text, last, lang: speechCode(onTwilio(lang)) }); },
    stop: () => null, // Twilio stops itself, and reports what was heard in its interrupt message
    listenIn(lang: Lang) { const code = speechCode(onTwilio(lang)); send({ type: "language", ttsLanguage: code, transcriptionLanguage: code }); },
    end(_how, bye) {
      const done = () => send({ type: "end", handoffData: JSON.stringify(bye ? { say: bye.text, lang: bye.lang } : {}) });
      if (bye) done(); else setTimeout(done, Math.min(12_000, spoken * 75 + 800)); // let the last words finish
    },
  };
  ws.on("message", (raw) => {
    let m: Record<string, string | boolean>;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.type === "setup" && !talk) {
      void (async () => {
        const call = await one<Call>("SELECT * FROM calls WHERE external_id = ? AND status = 'live'", String(m.callSid));
        if (!call) return ws.close();
        id = call.id; talk = new Conversation(id, call.language, voice);
        talk.await((await one<{ text: string }>("SELECT text FROM turns WHERE call_id = ? AND role = 'agent' ORDER BY id LIMIT 1", id))?.text ?? "");
        await startTwilioRecording(call);
      })().catch((e: Error) => { console.error("Twilio setup:", e.message); ws.close(); });
    } else if (m.type === "prompt" && m.last) { spoken = 0; void talk?.hear(String(m.voicePrompt ?? ""), String(m.lang ?? "")); }
    else if (m.type === "interrupt") talk?.interrupt(String(m.utteranceUntilInterrupt ?? ""));
    else if (m.type === "error") console.error("Twilio live voice:", m.description);
  });
  ws.on("close", () => {
    talk?.release();
    // If the line only fell back to the simpler mode, the call carries on there.
    if (id) setTimeout(() => { void getCall(id).then((c) => { if (c?.status === "live" && c.provider !== "twilio-simple") return endCall(id); }); }, 15_000);
  });
}
