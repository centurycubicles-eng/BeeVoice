import WebSocket from "ws";
import { speechCode } from "../lib/languages";
import type { AgentConfig, Lang } from "../lib/types";

const http = () => (process.env.SARVAM_BASE_URL || "https://api.sarvam.ai").replace(/\/$/, "");
const key = () => ({ "api-subscription-key": process.env.SARVAM_API_KEY! });

/** Turns written text into telephone audio (16-bit, one channel). */
export async function sayAloud(text: string, lang: Lang, voice: AgentConfig["voice"], rate: number): Promise<Buffer> {
  const r = await fetch(http() + "/text-to-speech", { method: "POST", signal: AbortSignal.timeout(12_000), headers: { ...key(), "Content-Type": "application/json" },
    body: JSON.stringify({ text: text.slice(0, 2500), language_code: speechCode(lang), model: "bulbul:v3", speaker: voice === "male" ? "rahul" : "priya", speech_sample_rate: rate, output_audio_codec: "linear16", enable_preprocessing: true }) });
  if (!r.ok) throw new Error(`Sarvam speech answered ${r.status}`);
  const b = Buffer.concat(((await r.json()).audios as string[]).map((a) => Buffer.from(a, "base64")));
  // Some formats arrive inside a WAV wrapper; the phone line needs only the sound.
  return b.subarray(0, 4).toString("latin1") === "RIFF" ? b.subarray(b.indexOf("data", 0, "latin1") + 8) : b;
}

/** Listens to the caller and reports words as they are spoken. */
export class Listener {
  private ws!: WebSocket; private held: Buffer[] = []; private tries = 0; private closed = false;
  constructor(private rate: number, private langs: Lang[], private on: { partial(t: string): void; final(t: string, lang?: string): void; lost(): void }) { this.open(); }
  private open() {
    const codes = [...new Set(this.langs.map(speechCode))];
    const q = new URLSearchParams({ language_code: codes.length > 1 ? "auto" : codes[0], sample_rate: String(this.rate), encoding: "linear16", stream_type: "fast", silence_duration_ms: "600", model: "saaras:v4" });
    const ws = (this.ws = new WebSocket(`${http().replace(/^http/, "ws")}/speech-to-text-realtime/ws?${q}`, { headers: key() }));
    ws.on("open", () => { for (const b of this.held.splice(0)) ws.send(b); });
    ws.on("message", (raw) => {
      let m: { event?: string; text?: string; language?: string; message?: string };
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.event === "transcript.partial" && m.text?.trim()) this.on.partial(m.text);
      else if (m.event === "transcript.final") { this.tries = 0; if (m.text?.trim()) this.on.final(m.text, m.language); }
      else if (m.event === "error") console.error("Sarvam listening:", m.message);
    });
    ws.on("error", (e) => console.error("Sarvam listening:", e.message));
    ws.on("close", () => { if (this.closed) return; if (++this.tries > 3) { this.closed = true; this.on.lost(); } else setTimeout(() => !this.closed && this.open(), 300 * this.tries); });
  }
  push(b: Buffer) {
    if (this.closed) return;
    const max = this.rate * 2 * 0.2; // 200 ms at a time; the service refuses very long pieces
    for (let i = 0; i < b.length; i += max) { const p = b.subarray(i, i + max); if (this.ws.readyState === WebSocket.OPEN) this.ws.send(p); else if (this.held.length < 50) this.held.push(p); }
  }
  close() { this.closed = true; if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ event: "end" })); setTimeout(() => this.ws.terminate(), 300); }
}
