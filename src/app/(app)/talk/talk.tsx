"use client";
import { ArrowUp, Check, Mic, Phone, PhoneOff, Square, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Orb } from "@/components/ui";
import { isRegional, REGIONAL, speechCode } from "@/lib/languages";
import type { Lang } from "@/lib/types";

type A = { id: number; name: string; business: string; industry: string; published: boolean; hindi: boolean; langs: Lang[]; voice: string; questions: Record<string, string>; look: Record<string, string> };
type Line = { who: "caller" | "agent" | "staff"; text: string };
type Note = { kind: string; text: string };
type Recognition = { lang: string; interimResults: boolean; start(): void; abort(): void; onaudiostart: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onend: () => void; onerror: (e: { error: string }) => void };

const TRY: Record<string, string[]> = {
  clinic: ["Kal Dr. Rao se milna hai", "What are the consultation fees?", "मुझे डॉक्टर मीरा से अपॉइंटमेंट चाहिए"],
  realestate: ["I'm looking for a 3 BHK in Sector 82", "2 BHK ka price kya hai?", "Sunday ko site visit karna hai"],
  education: ["What is the fee for MBA?", "Hostel hai kya?", "I want admission in BCA"], general: ["I'd like to book an appointment", "Can someone call me back?"],
};

/** Words only, for comparing what was heard with what is being said. */
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

export function Talk({ agents, initial, initialDraft }: { agents: A[]; initial: number; initialDraft: boolean }) {
  const [agentId, setAgentId] = useState(initial), [draft, setDraft] = useState(initialDraft), [lang, setLang] = useState<Lang>("en");
  const [callId, setCallId] = useState<number | null>(null), [ended, setEnded] = useState(""), [lines, setLines] = useState<Line[]>([]), [notes, setNotes] = useState<Note[]>([]), [slots, setSlots] = useState<Record<string, string>>({});
  const [text, setText] = useState(""), [state, setState] = useState<"idle" | "thinking" | "speaking" | "listening">("idle"), [error, setError] = useState(""), [heard, setHeard] = useState("");
  const [mute, setMute] = useState(false), [canListen, setCanListen] = useState(false), [mic, setMic] = useState<"starting" | "slow" | "ready">("starting");
  const agent = agents.find((a) => a.id === agentId) ?? agents[0];
  const rec = useRef<Recognition | null>(null), hands = useRef(false), muted = useRef(false), live = useRef<number | null>(null), micLang = useRef("en-IN"), box = useRef<HTMLDivElement>(null), utter = useRef<SpeechSynthesisUtterance | null>(null);
  // What is being said now, and how far it has got, so an interruption keeps only what was heard.
  const saying = useRef<{ words: Set<string>; at: number; until: number } | null>(null), cut = useRef<number | null>(null), sending = useRef(false), staffSeen = useRef(0), tape = useRef<{ rec: MediaRecorder; stop: () => void } | null>(null), [taken, setTaken] = useState(false), [taping, setTaping] = useState(false);

  useEffect(() => {
    setCanListen("SpeechRecognition" in window || "webkitSpeechRecognition" in window); window.speechSynthesis?.getVoices();
    return () => { live.current = null; hands.current = false; rec.current?.abort(); window.speechSynthesis?.cancel(); tape.current?.stop(); };
  }, []);
  // A staff member can take over a test call from its page. Fetch what they say and speak it.
  useEffect(() => {
    if (!callId || ended) return;
    const t = setInterval(async () => {
      const id = live.current; if (!id) return;
      const j = await fetch(`/api/call/${id}?after=${staffSeen.current}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!j || live.current !== id) return;
      setTaken(j.taken);
      for (const m of j.staff as { id: number; text: string; lang: Lang }[]) { if (m.id <= staffSeen.current) continue; staffSeen.current = m.id; setLines((x) => [...x, { who: "staff", text: m.text }]); speak(m.text, m.lang, again); }
      if (j.status !== "live" && !sending.current) { live.current = null; stopMic(); setEnded(j.status); tape.current?.stop(); }
    }, 2000);
    return () => clearInterval(t);
  }, [callId, ended]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lines, heard, state]);

  function hush() { if (utter.current) utter.current.onend = null; utter.current = null; saying.current = null; window.speechSynthesis?.cancel(); }
  const again = () => { if (hands.current && live.current) { if (rec.current) setState("listening"); else listen(); } };
  function speak(t: string, l: Lang, then?: () => void) {
    hush();
    const synth = window.speechSynthesis;
    if (muted.current || !synth) { setState("idle"); then?.(); return; }
    const code = speechCode(l), u = new SpeechSynthesisUtterance(t.replace(/₹\s?(\d[\d,]*(?:\.\d+)?)/g, l === "hi" || l === "hing" ? "$1 रुपये" : l === "en" ? "$1 rupees" : "₹$1"));
    const voices = synth.getVoices(), fit = voices.filter((v) => v.lang.replace("_", "-") === code), pool = fit.length ? fit : voices.filter((v) => v.lang.startsWith(code.slice(0, 2)));
    const want = agent.voice === "male" ? /ravi|hemant|madhur|prabhat|male\b/i : /heera|kalpana|swara|neerja|google|female/i;
    u.lang = code; u.voice = pool.find((v) => want.test(v.name)) ?? pool[0] ?? null;
    const done = () => { if (utter.current !== u) return; utter.current = null; if (saying.current) saying.current.until = Date.now() + 700; setState("idle"); then?.(); };
    u.onend = done; u.onerror = done; utter.current = u; setState("speaking");
    const now = { words: new Set(plain(t)), at: 0, until: Infinity }; saying.current = now;
    u.onboundary = (e) => { now.at = e.charIndex; };
    synth.speak(u);
    if (hands.current && live.current && canListen) listen(true); // keep an ear open, so the caller can interrupt
  }
  /** With `over`, listens while the receptionist is still speaking and stops the speech once the caller really says something. */
  function listen(over = false) {
    if (!live.current) return;
    if (rec.current) { const old = rec.current; rec.current = null; old.abort(); }
    if (!over) hush(); setError(""); setHeard("");
    const C = ((window as never as Record<string, unknown>).SpeechRecognition ?? (window as never as Record<string, unknown>).webkitSpeechRecognition) as new () => Recognition;
    const r = new C(); let final = "", echoes = new Set<number>();
    // Some browsers first download a speech model, so "listening" is only shown once audio is really being captured.
    setMic("starting"); const slow = setTimeout(() => { if (rec.current === r) setMic("slow"); }, 1500);
    const ready = () => { clearTimeout(slow); if (rec.current === r) setMic("ready"); };
    r.onaudiostart = ready;
    r.lang = micLang.current; r.interimResults = true;
    r.onresult = (e) => { ready(); let all = Array.from(e.results);
      // The microphone also hears the receptionist through the speakers. Leave out phrases made of the words being spoken.
      const s = saying.current;
      if (s && Date.now() < s.until) {
        all.forEach((x, i) => { const w = plain(x[0].transcript); if (w.length && w.filter((y) => s.words.has(y)).length / w.length >= 0.6) echoes.add(i); else echoes.delete(i); });
        if (utter.current && all.some((x, i) => !echoes.has(i) && plain(x[0].transcript).length)) { cut.current = s.at; hush(); setState("listening"); }
      }
      all = all.filter((_, i) => !echoes.has(i)); if (!all.length) return;
      setHeard(all.map((x) => x[0].transcript).join(" ")); final = all.filter((x) => x.isFinal).map((x) => x[0].transcript).join(" "); };
    r.onerror = (e) => { if (e.error === "no-speech" && utter.current) return; if (e.error === "aborted") { if (rec.current === r) hands.current = false; return; } hands.current = false; setError(e.error === "not-allowed" ? "The browser blocked the microphone. Allow it from the address bar, or type instead." : e.error === "no-speech" ? "I didn't hear anything. Press Speak to try again." : "Speech recognition isn't available right now. You can type instead."); };
    r.onend = () => { clearTimeout(slow); if (rec.current !== r) return; rec.current = null; setHeard("");
      if (final.trim()) { setState("idle"); void send(final); }
      else if (hands.current && (utter.current || echoes.size)) listen(!!utter.current); // it only heard the receptionist
      else setState("idle"); };
    rec.current = r; hands.current = true; if (!over) setState("listening"); r.start();
  }
  function stopMic() { hands.current = false; const r = rec.current; rec.current = null; r?.abort(); setHeard(""); setState("idle"); }

  async function post(url: string, body: object) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || "Something went wrong"); return j;
  }
  async function start() {
    setError(""); setLines([]); setNotes([]); setSlots({}); setEnded(""); setState("thinking");
    try {
      const j = await post("/api/call", { agentId, draft: draft || !agent.published, lang: agent.langs.includes(lang) ? lang : "en" });
      live.current = j.callId; micLang.current = speechCode(j.lang); staffSeen.current = 0; cut.current = null; setTaken(false); setCallId(j.callId); if (j.record) void record(j.callId); setLines([{ who: "agent", text: j.text }]); speak(j.text, j.lang);
    } catch (e) { setError((e as Error).message); setState("idle"); }
  }
  /** Saves the caller's microphone when this receptionist records calls. */
  async function record(id: number) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (live.current !== id) { mic.getTracks().forEach((t) => t.stop()); return; }
      const parts: Blob[] = [], m = new MediaRecorder(mic);
      m.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      m.onstop = () => { mic.getTracks().forEach((t) => t.stop()); setTaping(false); void fetch(`/api/calls/${id}/recording`, { method: "PUT", body: new Blob(parts, { type: m.mimeType }) }).catch(() => {}); };
      tape.current = { rec: m, stop: () => { tape.current = null; if (m.state !== "inactive") m.stop(); } };
      m.start(1000); setTaping(true);
    } catch { /* no microphone: the test call goes on without a recording */ }
  }
  async function send(t: string) {
    t = t.trim(); if (!t || !live.current || sending.current) return;
    const cutAt = cut.current ?? (utter.current ? saying.current?.at : undefined); cut.current = null; sending.current = true;
    hush(); if (rec.current) { const r = rec.current; rec.current = null; r.abort(); }
    setText(""); setError(""); setLines((x) => [...x, { who: "caller", text: t }]); setState("thinking");
    try {
      const j = await post(`/api/call/${live.current}`, { text: t, cutAt });
      if (j.text) setLines((x) => [...x, { who: "agent", text: j.text }]); setNotes((x) => [...x, ...j.actions]); setSlots(j.slots);
      micLang.current = speechCode(j.lang);
      if (j.ended) { live.current = null; hands.current = false; setEnded(j.ended); tape.current?.stop(); }
      if (j.text) speak(j.text, j.lang, again); else { setState("idle"); again(); } // no reply: a staff member has the call
    } catch (e) { setError((e as Error).message); setState("idle"); } finally { sending.current = false; }
  }
  async function hangUp() {
    const id = live.current; live.current = null; stopMic(); hush(); setEnded("completed"); tape.current?.stop();
    if (id) await post(`/api/call/${id}`, { end: true }).catch((e) => setError(e.message));
  }
  if (!agent) return <p>Create a receptionist first.</p>;
  const on = !!callId && !ended, status = on && taken && state !== "thinking" && state !== "listening" ? "Staff have the call" : !callId ? "Ready" : ended === "transferred" ? "Transferred to staff" : ended ? "Call ended" : { idle: "On the line", thinking: "Thinking", speaking: "Speaking", listening: mic === "ready" ? "Listening to you" : "Getting the microphone ready" }[state];
  const facts = [["Name", slots.name], ["Phone", slots.phone], ...Object.entries(agent.questions).map(([k, l]) => [l, slots[k]])];

  const mood = ended ? "ended" : !callId || (state === "listening" && mic !== "ready") ? "idle" : state;
  return <div className="grid gap-3 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
    <section className="stage flex flex-col items-center px-6 pt-10 pb-6 text-center lg:min-h-[640px]" style={{ "--stage-a": agent.look["--stage-a"], "--stage-b": agent.look["--stage-b"], "--brand": agent.look["--brand"], "--on-brand": agent.look["--on-brand"], "--orb-hi": agent.look["--orb-hi"], "--orb-lo": agent.look["--orb-lo"] } as CSSProperties}>
      <div className="my-auto grid justify-items-center py-6"><div className="hidden sm:block"><Orb size={210} state={mood} /></div><div className="sm:hidden"><Orb size={130} state={mood} /></div>
        <p className="display mt-9 text-[34px] leading-none">{agent.name}</p><p className="mt-2 text-white/75">{agent.business}</p><p role="status" className="mt-5 rounded-full border border-white/15 bg-white/8 px-3.5 py-1 text-[14px] font-medium">{status}</p>
        {state === "listening" && mic === "slow" && <p role="status" className="mt-3 max-w-[290px] text-[14px] text-white/75">Your browser may be downloading its speech model. This can happen once for each language. You can type while you wait.</p>}{taping && <p className="mt-3 text-[14px] text-white/75">Recording this test call</p>}</div>
      {on ? <div className="grid w-full gap-2">
        {canListen && <button type="button" className={`btn min-h-14 w-full text-[17px] ${state === "listening" ? "border-transparent bg-white text-[#121115] hover:border-transparent" : "btn-main"}`} disabled={state === "thinking"} onClick={() => (state === "listening" ? stopMic() : listen())}>{state === "listening" ? <><Square size={18} />{mic === "ready" ? "Stop listening" : "Cancel"}</> : <><Mic size={19} />Speak</>}</button>}
        <div className="grid grid-cols-2 gap-2"><button className="glass" aria-pressed={mute} onClick={() => { muted.current = !mute; setMute(!mute); if (!mute) { hush(); if (state === "speaking") setState("idle"); } }}>{mute ? <><Volume2 size={17} />Voice on</> : <><VolumeX size={17} />Voice off</>}</button><button className="glass border-transparent bg-[#c93a30] hover:bg-[#b03027]" onClick={hangUp}><PhoneOff size={17} />Hang up</button></div></div>
        : ended ? <button className="btn btn-main min-h-14 w-full text-[17px]" onClick={() => { hush(); setCallId(null); setError(""); setState("idle"); }}><Phone size={18} />New call</button>
        : <button className="btn btn-main min-h-14 w-full text-[17px]" onClick={start} disabled={state === "thinking"}><Phone size={18} />Start call</button>}
    </section>
    <section className="sheet flex min-h-[460px] flex-col overflow-hidden lg:h-[max(640px,calc(100vh-230px))]">
      {!callId ? <div className="grid max-w-xl flex-1 content-center gap-7 px-6 py-8 sm:px-10">
        <h2 className="text-[26px]">Who should pick up?</h2>
        <div role="radiogroup" aria-label="Receptionist" className="grid gap-2">{agents.map((a) => <label key={a.id} className={`flex cursor-pointer items-center gap-4 rounded-ctl border p-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-brandink ${a.id === agent.id ? "border-brandink bg-brandsoft" : "border-line hover:border-field"}`}><input type="radio" name="who" className="sr-only" checked={a.id === agent.id} onChange={() => setAgentId(a.id)} /><span style={{ "--brand": a.look["--brand"], "--orb-hi": a.look["--orb-hi"], "--orb-lo": a.look["--orb-lo"] } as CSSProperties}><Orb size={40} /></span><span><b className="block leading-tight font-semibold">{a.name}</b><span className="text-[14px] text-mute">{a.business}{a.published ? "" : ", draft"}</span></span></label>)}</div>
        {agent.langs.length > 1 && <fieldset><legend className="lab">Greeting language</legend><div className="inline-flex max-w-full flex-wrap gap-1 rounded-ctl border border-line bg-sunken p-1">{agent.langs.map((v) => [v, isRegional(v) ? REGIONAL[v].own : v === "hi" ? "हिन्दी" : "English"] as const).map(([v, l]) => <label key={v} className={`cursor-pointer rounded-ctl px-4 py-1 font-semibold has-focus-visible:outline-2 has-focus-visible:outline-brandink ${lang === v ? "bg-card shadow-sm" : "text-mute"}`}><input type="radio" name="lang" className="sr-only" checked={(agent.langs.includes(lang) ? lang : "en") === v} onChange={() => setLang(v)} />{l}</label>)}</div><p className="hint mt-2">The receptionist switches when the caller does.</p></fieldset>}
        {agent.published && <label className="flex items-center gap-2.5"><input type="checkbox" className="size-4 accent-brandink" checked={draft} onChange={(e) => setDraft(e.target.checked)} />Use unpublished draft changes</label>}
        {error && <p role="alert" className="font-semibold text-bad">{error}</p>}
      </div> : <>
        <div ref={box} className="flex-1 space-y-3 overflow-y-auto px-5 py-6 sm:px-7" aria-live="polite">
          {lines.map((l, i) => <div key={i} className={`line-in w-fit max-w-[84%] px-4 py-2.5 ${l.who === "caller" ? "ml-auto rounded-[18px] rounded-br-[5px] bg-brandsoft" : "rounded-[18px] rounded-bl-[5px] bg-sunken"}`}><span className="sr-only">{l.who === "caller" ? "Caller: " : l.who === "staff" ? "" : `${agent.name}: `}</span>{l.who === "staff" && <b className="block text-[13px] text-mute">Staff</b>}{l.text}</div>)}
          {heard && <div className="ml-auto w-fit max-w-[84%] rounded-[18px] border border-dashed border-brandink px-4 py-2.5 text-mute">{heard}</div>}
          {state === "thinking" && <p className="text-mute">{agent.name} is thinking…</p>}
          {ended && <p className="pt-3 text-center text-mute">{ended === "transferred" ? "Transferred. On a phone call, staff would pick up here." : "Call ended."} <Link className="link" href={`/calls/${callId}`}>Open the call record</Link></p>}
        </div>
        <div className="border-t border-line bg-sunken/50 px-5 py-4 sm:px-7"><h2 className="text-[15px]">What {agent.name} wrote down</h2>
          <dl className="mt-1.5 flex flex-wrap gap-x-7 gap-y-1">{facts.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-mute">{k}</dt><dd className={v ? "font-semibold break-words" : "text-mute"}>{v || "not yet"}</dd></div>)}</dl>
          {!!notes.length && <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto text-[14px]">{notes.map((n, i) => <li key={i} className={`flex gap-2 ${n.kind === "alert" ? "font-semibold text-bad" : ""}`}><Check size={16} className="mt-0.5 shrink-0 text-good" />{n.text}</li>)}</ul>}</div>
        {(error || on) && <div className="border-t border-line p-4 sm:px-7">
          {error && <p role="alert" className="mb-2 font-semibold text-bad">{error}</p>}
          {on && <>{lines.length === 1 && <div className="mb-3 flex flex-wrap gap-2">{TRY[agent.industry]?.filter((t) => agent.hindi || /^(I|What|Can)/.test(t)).map((t) => <button key={t} className="btn btn-small font-medium" onClick={() => send(t)}>{t}</button>)}</div>}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}><input className="field min-w-0 flex-1" aria-label="Type what the caller says" placeholder="Type what the caller says" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} /><button className="btn" aria-label="Send" disabled={!text.trim() || state === "thinking"}><ArrowUp size={19} /></button></form></>}
        </div>}</>}
    </section></div>;
}
