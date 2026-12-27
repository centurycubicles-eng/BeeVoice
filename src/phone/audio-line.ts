import type { WebSocket } from "ws";
import { endCall, getCall } from "../lib/calls";
import { languagesOf } from "../lib/languages";
import { answerPhone } from "../lib/phone";
import { Recorder } from "../lib/recordings";
import type { AgentConfig, Lang } from "../lib/types";
import { Conversation, type Voice } from "./conversation";
import { Listener, sayAloud } from "./speech";

/** How a phone company wraps sound. Exotel and Knowlarity both send raw audio, unlike Twilio. */
type Carrier = { rate: number; play(b: Buffer): void; clear(): void; hangUp(how: "completed" | "transferred"): void };
type Bit = { text: string; audio: Promise<Buffer> };
const LEAD = 300; // ms of sound sent ahead, small enough that an interruption feels immediate

class Speaker {
  private bits: Bit[] = []; private text = ""; private playing: { text: string; b: Buffer; at: number } | null = null; private said = ""; private due = 0; private timer: NodeJS.Timeout; private loading = false; private idle: (() => void)[] = []; private era = 0;
  constructor(private carrier: Carrier, private voice: AgentConfig["voice"], private rec: Recorder | null) { this.timer = setInterval(() => void this.tick(), 50); }
  add(text: string, lang: Lang, last: boolean) {
    this.text += text;
    // Speak each sentence as soon as it is complete, instead of waiting for the whole reply.
    for (;;) {
      const m = this.text.match(/^[\s\S]*?[.!?।]["”']?(?=\s)/) ?? (last ? this.text.match(/^[\s\S]+$/) : null);
      if (!m) break;
      this.text = this.text.slice(m[0].length);
      const t = m[0].trim();
      if (!t) continue;
      const audio = sayAloud(t, lang, this.voice, this.carrier.rate); audio.catch(() => {});
      this.bits.push({ text: t, audio });
    }
  }
  private async tick() {
    const now = Date.now(), size = (this.carrier.rate * 2) / 10; // 100 ms
    if (!this.playing) {
      if (this.loading) return;
      const next = this.bits.shift();
      if (!next) { if (now >= this.due) { this.said = ""; for (const f of this.idle.splice(0)) f(); } return; }
      this.loading = true; const era = this.era;
      try { const b = await next.audio; if (era === this.era && b.length) this.playing = { text: next.text, b, at: 0 }; } catch (e) { console.error("Speech:", (e as Error).message); } finally { this.loading = false; }
      return;
    }
    const p = this.playing;
    if (this.due < now) this.due = now;
    while (this.due - now < LEAD && p.at < p.b.length) {
      let b = p.b.subarray(p.at, p.at + size); p.at += size;
      if (b.length % (size / 5)) b = Buffer.concat([b, Buffer.alloc(size / 5 - (b.length % (size / 5)))]); // whole 20 ms frames only
      this.carrier.play(b); this.rec?.agent(b); this.due += (b.length / (this.carrier.rate * 2)) * 1000;
    }
    if (p.at >= p.b.length) { this.said = `${this.said} ${p.text}`.trim(); this.playing = null; }
  }
  /** Talking, or about to. */
  get active() { return !!(this.playing || this.bits.length || this.loading || Date.now() < this.due); }
  stop(): string | null {
    if (!this.active) return null;
    const p = this.playing, heard = p ? p.text.slice(0, Math.round((p.text.length * Math.max(0, p.at - this.carrier.rate * 2 * LEAD / 1000)) / p.b.length)).replace(/\S*$/, "") : "";
    const all = `${this.said} ${heard}`.trim();
    this.era++; this.bits = []; this.text = ""; this.playing = null; this.said = ""; this.due = 0; this.carrier.clear();
    return all;
  }
  /** Runs once everything has been spoken. */
  after(f: () => void) { this.idle.push(f); }
  close() { clearInterval(this.timer); }
}

class AudioCall {
  private ready = false; private listener: Listener | null = null; private speaker!: Speaker; private rec: Recorder | null = null; private talk: Conversation | null = null; private id = 0; private early: Buffer[] = []; private closed = false;
  constructor(private carrier: Carrier) {}
  async begin(o: { to: string; from: string; externalId: string; provider: string }) {
    const a = await answerPhone(o);
    if (!a || a.again || this.closed) return this.carrier.hangUp("completed");
    const cfg = JSON.parse(a.call.config) as AgentConfig;
    this.id = a.call.id;
    if (cfg.record && !a.blocked) this.rec = new Recorder(this.id, this.carrier.rate);
    const sp = (this.speaker = new Speaker(this.carrier, cfg.voice, this.rec));
    const voice: Voice = {
      speak: (t, l, last) => sp.add(t, l, last), stop: () => sp.stop(), listenIn: () => {}, // it already listens for every language this receptionist speaks
      end: (how, bye) => { if (bye) sp.add(bye.text, bye.lang, true); const go = () => { this.stop(); this.carrier.hangUp(how); }; sp.after(go); setTimeout(go, 20_000).unref(); },
    };
    sp.add(a.text, a.lang, true);
    if (a.blocked) { const how = a.blocked; sp.after(() => { this.stop(); this.carrier.hangUp(how); }); return; }
    const talk = (this.talk = new Conversation(this.id, a.lang, voice)); talk.await(a.text);
    this.listener = new Listener(this.carrier.rate, languagesOf(cfg), {
      partial: (t) => { if (t.trim().length > 2 && sp.active) talk.interrupt(); },
      final: (t, l) => { if (sp.active) talk.interrupt(); void talk.hear(t, l); },
      lost: () => { const how = cfg.transferNumber ? "transferred" : "completed"; void endCall(this.id, how).then(() => talk.finish(how)); },
    });
    this.ready = true; for (const b of this.early.splice(0)) this.audio(b);
  }
  audio(b: Buffer) { if (this.closed) return; if (!this.ready) { if (this.early.length < 100) this.early.push(b); return; } this.rec?.caller(b); this.listener!.push(b); }
  stop() { if (this.closed) return; this.closed = true; this.listener?.close(); this.speaker?.close(); this.talk?.release(); this.rec?.finish(); }
  dropped() { this.stop(); if (this.id) void getCall(this.id).then(async (c) => { if (c?.status === "live") await endCall(this.id); }); }
}

export function exotelLine(ws: WebSocket) {
  let call: AudioCall | null = null, sid = "";
  const send = (m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  ws.on("message", (raw) => {
    let m: { event?: string; stream_sid?: string; start?: { stream_sid?: string; call_sid?: string; from?: string; to?: string; media_format?: { sample_rate?: string | number } }; media?: { payload?: string } };
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.event === "start" && m.start && !call) {
      sid = m.stream_sid ?? m.start.stream_sid ?? "";
      const rate = Number(m.start.media_format?.sample_rate) || 8000;
      if (rate !== 8000 && rate !== 16000) { console.error(`Exotel sent ${rate} Hz sound. Use 8000 or 16000 in the Voicebot applet.`); return ws.close(); }
      call = new AudioCall({ rate, play: (b) => send({ event: "media", stream_sid: sid, media: { payload: b.toString("base64") } }), clear: () => send({ event: "clear", stream_sid: sid }), hangUp: () => ws.close(1000) });
      void call.begin({ to: m.start.to ?? "", from: m.start.from ?? "", externalId: m.start.call_sid ?? "", provider: "exotel" }).catch((e) => { console.error("Exotel call:", e.message); ws.close(); });
    } else if (m.event === "media" && m.media?.payload) call?.audio(Buffer.from(m.media.payload, "base64"));
    else if (m.event === "stop") call?.dropped();
  });
  ws.on("close", () => call?.dropped());
}

/** Built from a Knowlarity partner's published format. Knowlarity does not publish its own, so confirm it with them before going live. */
export function knowlarityLine(ws: WebSocket) {
  let call: AudioCall | null = null;
  const send = (data: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "playAudio", data: { audioContentType: "wave", ...data } })); };
  ws.on("message", (raw, binary) => {
    const b = raw as Buffer;
    if (call && binary) return call.audio(b);
    if (call) return;
    let m: { uuid?: string; sample_rate?: number; from?: string; to?: string };
    try { m = JSON.parse(String(b)); } catch { return; }
    if (!m.uuid) return;
    call = new AudioCall({ rate: Number(m.sample_rate) === 8000 ? 8000 : 16000, play: (x) => send({ audioContent: x.toString("base64") }), clear: () => {}, // nothing to clear: only 0.3 s is ever sent ahead
      hangUp: (how) => { send({ audioContent: "None", textContent: how === "transferred" ? "asr_disconnect=true,parameter1=default" : "asr_disconnect=true" }); setTimeout(() => ws.close(1000), 1000); } });
    void call.begin({ to: m.to ?? "", from: m.from ?? "", externalId: m.uuid, provider: "knowlarity" }).catch((e) => { console.error("Knowlarity call:", e.message); ws.close(); });
  });
  ws.on("close", () => call?.dropped());
}
