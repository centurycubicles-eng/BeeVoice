import { cutShort, endCall, getCall, isTaken, lines, processTurn, type LiveLine } from "../lib/calls";
import { phrase } from "../lib/languages";
import type { Lang } from "../lib/types";

export type Voice = {
  /** Say a piece of a reply. `last` closes the reply. */
  speak(text: string, lang: Lang, last: boolean): void;
  /** Stop talking now. Returns what was heard, when the connection knows it. */
  stop(): string | null;
  listenIn(lang: Lang): void;
  end(how: "completed" | "transferred", bye?: { text: string; lang: Lang }): void;
};
const SECONDS_PER_LETTER = 0.075;

/** One live phone call, whichever company carries it. Handles turns, interruptions, silence and staff taking over. */
export class Conversation implements LiveLine {
  private waiting: string[] = []; private turn = 0; private busy = false; private quiet = 0; private timer?: NodeJS.Timeout; private over = false; private heard?: string;
  constructor(readonly callId: number, private lang: Lang, private voice: Voice, private patience = 9000) { lines.set(callId, this); }

  /** Starts waiting for the caller, once the given text has been spoken. */
  await(text: string) { this.wait(text.length * SECONDS_PER_LETTER * 1000); }
  private wait(speaking = 0) {
    clearTimeout(this.timer);
    if (!this.over) this.timer = setTimeout(() => void this.silence(), speaking + this.patience);
  }
  private async silence() {
    if (this.over || this.busy) return;
    if (await isTaken(this.callId)) return this.wait();
    if (++this.quiet > 2) { const text = phrase(this.lang, "bye"); await endCall(this.callId); return this.close("completed", { text, lang: this.lang }); }
    const text = phrase(this.lang, "silent");
    this.voice.speak(text, this.lang, true); this.await(text);
  }
  /** The caller started talking. */
  interrupt(heard?: string) {
    clearTimeout(this.timer);
    const said = this.voice.stop() ?? heard;
    if (said !== undefined && !this.busy) void cutShort(this.callId, said);
  }
  async hear(text: string, heardLang?: string) {
    if (this.over || !text.trim()) return;
    clearTimeout(this.timer); this.quiet = 0; this.waiting.push(text.trim()); this.turn++; this.heard = heardLang;
    if (this.busy) return; // the running loop picks it up
    this.busy = true;
    try {
      while (this.waiting.length && !this.over) {
        const input = this.waiting.splice(0).join(" ").slice(0, 1000), turn = this.turn;
        let started = false;
        const r = await processTurn(this.callId, input, { heard: this.heard, stale: () => !started && this.turn !== turn, onText: (piece, lang) => {
          if (this.over || (!started && this.turn !== turn)) return;
          started = true; this.voice.speak(piece, lang, false);
        } }).catch((e: Error) => { console.error("Live call:", e.message); return null; });
        if (!r) { if ((await getCall(this.callId))?.status !== "live") this.close("completed"); break; }
        if (r.lang !== this.lang) { this.lang = r.lang; this.voice.listenIn(r.lang); }
        if (r.held) continue;
        if (r.ended) { if (started) this.voice.speak("", r.lang, true); this.close(r.ended, started ? undefined : { text: r.text, lang: r.lang }); break; }
        this.voice.speak(started ? "" : r.text, r.lang, true);
        this.await(r.text);
      }
    } finally { this.busy = false; if (!this.over && (await isTaken(this.callId))) this.wait(); }
  }
  staff(text: string, lang: Lang) { this.voice.stop(); this.voice.speak(text, lang, true); this.await(text); }
  hush() { this.voice.stop(); }
  finish(how: "completed" | "transferred") { if (!this.over) { this.voice.stop(); this.close(how, how === "transferred" ? { text: phrase(this.lang, "connect"), lang: this.lang } : undefined); } }
  private close(how: "completed" | "transferred", bye?: { text: string; lang: Lang }) { if (this.over) return; this.release(); this.voice.end(how, bye); }
  /** The line dropped. */
  release() { this.over = true; clearTimeout(this.timer); if (lines.get(this.callId) === this) lines.delete(this.callId); }
}
