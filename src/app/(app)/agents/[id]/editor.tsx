"use client";
import { useId, useState, useTransition, type ReactNode } from "react";
import { saveAgent, type Result } from "@/app/actions";
import { langName, languagesOf, phrase, REGIONAL, REGIONS, welcome } from "@/lib/languages";
import type { AgentConfig, Lang } from "@/lib/types";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="grid gap-x-10 gap-y-4 border-b border-line px-5 py-7 last:border-0 sm:px-7 lg:grid-cols-[230px_minmax(0,1fr)]"><div><h2>{title}</h2>{note && <p className="hint mt-1">{note}</p>}</div><div className="grid gap-4 sm:grid-cols-2">{children}</div></section>;
}
function F({ label, hint, wide, area, ...p }: { label: string; hint?: string; wide?: boolean; area?: boolean; value: string | number; type?: string; placeholder?: string; disabled?: boolean; set: (v: string) => void }) {
  const id = useId(), { set, ...rest } = p, x = { id, className: "field", onChange: (e: { target: { value: string } }) => set(e.target.value), ...rest };
  return <div className={wide ? "sm:col-span-2" : ""}><label className="lab" htmlFor={id}>{label}</label>{area ? <textarea rows={3} {...x} /> : <input {...x} />}{hint && <p className="hint mt-1">{hint}</p>}</div>;
}
export function Editor({ id, initial, owner, ai }: { id: number; owner: boolean; ai: boolean; initial: AgentConfig }) {
  const [c, setC] = useState(initial), [msg, setMsg] = useState<Result | null>(null), [busy, go] = useTransition();
  const [hol, setHol] = useState(initial.holidays.join(", "));
  const put = (p: Partial<AgentConfig>) => { setC((o) => ({ ...o, ...p })); setMsg(null); };
  const row = <K extends "resources" | "questions">(k: K, i: number, p: Partial<AgentConfig[K][number]>) => put({ [k]: c[k].map((r, j) => (j === i ? { ...r, ...p } : r)) } as Partial<AgentConfig>);
  const save = (pub: boolean) => go(async () => setMsg(await saveAgent(id, { ...c, slotMinutes: Number(c.slotMinutes), holidays: hol.split(/[,\s]+/).filter(Boolean) }, pub)));
  const sel = (label: string, value: string, set: (v: string) => void, o: [string, string][]) => <div><label className="lab" htmlFor={label}>{label}</label><select id={label} className="field" value={value} onChange={(e) => set(e.target.value)}>{o.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>;
  return <form onSubmit={(e) => { e.preventDefault(); save(false); }}>
    <div className="sheet">
      <Part title="Identity" note="Tone applies to AI replies. Scripted replies keep one standard tone.">
        <F label="Receptionist name" value={c.agentName} set={(agentName) => put({ agentName })} /><F label="Business name" value={c.businessName} set={(businessName) => put({ businessName })} />
        {sel("Voice", c.voice, (v) => put({ voice: v as AgentConfig["voice"] }), [["female", "Female"], ["male", "Male"]])}{sel("Tone", c.tone, (v) => put({ tone: v as AgentConfig["tone"] }), [["friendly", "Friendly"], ["professional", "Professional"], ["formal", "Formal"]])}
      </Part>
      <Part title="Languages" note="Always speaks English. Switches when the caller does.">
        <fieldset className="sm:col-span-2"><legend className="lab">Also speaks</legend><div className="flex flex-wrap gap-x-5 gap-y-2"><label className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-brandink" checked={c.hindi} onChange={(e) => put({ hindi: e.target.checked, mainLang: undefined })} />Hindi and Hinglish</label>
          {REGIONS.map((l) => <label key={l} className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-brandink" checked={!!c.languages?.includes(l)} onChange={(e) => put({ languages: e.target.checked ? [...(c.languages ?? []), l] : c.languages?.filter((x) => x !== l), mainLang: c.mainLang === l ? undefined : c.mainLang })} />{REGIONAL[l].name}</label>)}</div>
          {!!c.languages?.length && !ai && <p className="hint mt-3">Without an AI key, the receptionist only takes a message, connects to staff and gives emergency numbers in {new Intl.ListFormat("en").format(c.languages.map(langName))}. Ask a native speaker to check these replies before you use them.</p>}
          {c.languages?.includes("pa") && <p className="hint mt-3">Punjabi works on Exotel and Knowlarity numbers. Twilio can&apos;t recognise spoken Punjabi.</p>}</fieldset>
        {languagesOf(c).length > 1 && sel("Answers phone calls in", c.mainLang ?? "en", (v) => put({ mainLang: v as Lang }), languagesOf(c).filter((l) => l !== "hing").map((l) => [l, langName(l)]))}
      </Part>
      <Part title="Greeting" note="Say that it's an AI and that the call is transcribed.">
        <F area wide label="Welcome message in English" value={c.welcomeEn} set={(welcomeEn) => put({ welcomeEn })} />{c.hindi && <F area wide label="Welcome message in Hindi" value={c.welcomeHi} set={(welcomeHi) => put({ welcomeHi })} />}
        {c.languages?.map((l) => <F key={l} area wide label={`Welcome message in ${REGIONAL[l].name}`} value={c.welcomes?.[l] ?? welcome({ ...c, record: false }, l)} set={(v) => put({ welcomes: { ...c.welcomes, [l]: v } })} />)}
        <F area wide label="Instructions and limits" hint="Used when an AI key is connected." value={c.instructions} set={(instructions) => put({ instructions })} />
      </Part>
      <Part title="Recording" note="Off unless you turn it on.">
        <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" className="size-4 accent-brandink" checked={!!c.record} onChange={(e) => put({ record: e.target.checked, recordDays: c.recordDays ?? 90 })} />Record calls</label>
        {c.record && <><F label="Days to keep recordings" type="number" value={c.recordDays ?? 90} set={(v) => put({ recordDays: Number(v) })} /><p className="hint self-end sm:pb-2">Callers hear “{phrase("en", "recorded")}” after the welcome message, in their language.</p></>}
      </Part>
      <Part title="Hours" note="Appointments are only offered inside these hours, in India time.">
        <fieldset className="sm:col-span-2"><legend className="lab">Open days</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-brandink" checked={c.openDays.includes(i)} onChange={(e) => put({ openDays: e.target.checked ? [...c.openDays, i].sort() : c.openDays.filter((x) => x !== i) })} />{d}</label>)}</div></fieldset>
        <F label="Opens" type="time" value={c.openTime} set={(openTime) => put({ openTime })} /><F label="Closes" type="time" value={c.closeTime} set={(closeTime) => put({ closeTime })} />
        <F label="Slot length in minutes" type="number" value={c.slotMinutes} set={(v) => put({ slotMinutes: Number(v) })} /><F label="Holidays" placeholder="2027-01-26, 2027-08-15" value={hol} set={(v) => { setHol(v); setMsg(null); }} />
      </Part>
      <Part title="Bookings" note="People, places or services a caller can book. Keywords help match what callers say.">
        <F label="What a booking is called" value={c.bookingNoun} set={(bookingNoun) => put({ bookingNoun })} />
        <div className="space-y-4 sm:col-span-2">{c.resources.map((r, i) => <div key={i} className="grid gap-3 rounded-[min(var(--r),16px)] bg-sunken p-4 sm:grid-cols-2"><F label="Name" value={r.name} set={(name) => row("resources", i, { name })} /><F label="Description" value={r.detail} set={(detail) => row("resources", i, { detail })} /><F wide label="Keywords, separated by commas" value={r.keywords} set={(keywords) => row("resources", i, { keywords })} /><button type="button" className="link justify-self-start" onClick={() => put({ resources: c.resources.filter((_, j) => j !== i) })}>Remove {r.name || "this"}</button></div>)}
          <button type="button" className="btn" onClick={() => put({ resources: [...c.resources, { name: "", detail: "", keywords: "" }] })}>Add someone or something to book</button></div>
      </Part>
      <Part title="Lead questions" note="Asked in order when a caller shows buying or joining interest.">
        <div className="space-y-4 sm:col-span-2">{c.questions.map((q, i) => <div key={q.key} className="grid gap-3 rounded-[min(var(--r),16px)] bg-sunken p-4 sm:grid-cols-2"><F label="Label" value={q.label} set={(label) => row("questions", i, { label })} /><F label="In English" value={q.en} set={(en) => row("questions", i, { en })} />{c.hindi && <><F label="In Hindi" value={q.hi} set={(hi) => row("questions", i, { hi })} /><F label="In Hinglish" value={q.hing} set={(hing) => row("questions", i, { hing })} /></>}<button type="button" className="link justify-self-start" onClick={() => put({ questions: c.questions.filter((_, j) => j !== i) })}>Remove question</button></div>)}
          <button type="button" className="btn" onClick={() => put({ questions: [...c.questions, { key: "q" + Date.now(), label: "", en: "", hi: "", hing: "" }] })}>Add a question</button></div>
      </Part>
      <Part title="Handing over" note="Without a staff number, the receptionist takes a call-back request instead.">
        <F label="Staff number for transfers" placeholder="+911140000000" value={c.transferNumber} set={(v) => put({ transferNumber: v.replace(/[\s-]/g, "") })} /><F label="Phone number callers dial" placeholder="+918000000000" hint={owner ? "Your Twilio, Exotel or Knowlarity number." : "Set by BeeVoice. Contact support to change it."} disabled={!owner} value={c.phoneNumber} set={(v) => put({ phoneNumber: v.replace(/[\s-]/g, "") })} />
        <F area wide label="Phrases that ask for a person" value={c.transferKeywords} set={(transferKeywords) => put({ transferKeywords })} /><F area wide label="Emergency phrases" hint="The caller is told to dial 112 or 108 straight away, before anything else." value={c.emergencyKeywords} set={(emergencyKeywords) => put({ emergencyKeywords })} />
      </Part>
    </div>
    <div className="sticky bottom-24 z-10 mt-3 flex flex-wrap items-center gap-3 rounded-box border border-line bg-card/95 p-3 shadow-xl backdrop-blur-xl lg:-bottom-6"><button className="btn" disabled={busy}>Save draft</button><button type="button" className="btn btn-main" disabled={busy} onClick={() => save(true)}>Publish</button><p role="status" className={`font-semibold ${msg?.ok ? "text-good" : "text-bad"}`}>{busy ? "" : msg?.message}</p></div>
  </form>;
}
