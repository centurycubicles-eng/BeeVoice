"use client";
import { ArrowUp, Hand, PhoneForwarded, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { liveAction } from "@/app/feature-actions";
import type { Turn } from "@/lib/types";
import { Line } from "./line";

type News = { status: string; turns: Turn[]; mine: boolean; by: string | null; canTake: boolean };
export function LiveCall({ id, agent, first, phone, transferTo }: { id: number; agent: string; first: Turn[]; phone: boolean; transferTo: boolean }) {
  const [turns, setTurns] = useState(first), [news, setNews] = useState<News | null>(null), [text, setText] = useState(""), [error, setError] = useState(""), [busy, go] = useTransition();
  const last = useRef(first.at(-1)?.id ?? 0), end = useRef<HTMLLIElement>(null), router = useRouter(), asking = useRef(false);
  async function ask() {
    if (asking.current) return; asking.current = true;
    try {
      const r = await fetch(`/api/calls/${id}/live`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ after: last.current }) });
      if (!r.ok) throw new Error();
      const n = (await r.json()) as News; setNews(n); setError((e) => (e === LOST ? "" : e));
      if (n.turns.length) { last.current = n.turns.at(-1)!.id; setTurns((t) => [...t, ...n.turns.filter((x) => !t.some((y) => y.id === x.id))]); }
      if (n.status !== "live") router.refresh();
    } catch { setError(LOST); } finally { asking.current = false; }
  }
  useEffect(() => { void ask(); const t = setInterval(ask, 1500); return () => clearInterval(t); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns.length]);
  const act = (what: "take" | "back" | "phone" | "say", words = "") => go(async () => { const r = await liveAction(id, what, words); setError(r.ok ? "" : r.message); if (r.ok && what === "say") setText(""); await ask(); });
  return <section className="sheet overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
      <div><h2>Live transcript</h2><p role="status" className="text-mute">{!news ? "Connecting…" : news.mine ? "You have the call. The caller hears what you type." : news.by ? `${news.by} has the call.` : `${agent} is answering.`}</p></div>
      <div className="flex flex-wrap gap-2">{news?.mine ? <button className="btn" disabled={busy} onClick={() => act("back")}><Undo2 size={17} />Hand back to {agent}</button> : <button className="btn btn-main" disabled={busy || !news?.canTake || !!news.by} onClick={() => act("take")}><Hand size={17} />Take over</button>}
        {phone && transferTo && news?.canTake && <button className="btn" disabled={busy} onClick={() => { if (confirm("Send this caller to the staff phone number now?")) act("phone"); }}><PhoneForwarded size={17} />Send to staff phone</button>}</div></div>
    <ol className="max-h-[56vh] space-y-3 overflow-y-auto p-5" aria-live="polite">{turns.map((t) => <Line key={t.id} t={t} agent={agent} />)}<li ref={end} /></ol>
    {news && !news.canTake && <p className="border-t border-line px-5 py-3 text-mute">This call isn&apos;t on a live voice connection, so you can follow it but not take over.</p>}
    {error && <p role="alert" className="border-t border-line px-5 py-3 font-semibold text-bad">{error}</p>}
    {news?.mine && <form className="flex gap-2 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) act("say", text); }}><input autoFocus className="field min-w-0 flex-1" aria-label="What the caller should hear" placeholder="Type what the caller should hear" maxLength={600} value={text} onChange={(e) => setText(e.target.value)} /><button className="btn btn-main" aria-label="Say it" disabled={busy || !text.trim()}><ArrowUp size={19} /></button></form>}
  </section>;
}
const LOST = "Lost contact with BeeVoice. Trying again.";
