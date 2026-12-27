"use client";
import { useActionState, useState } from "react";
import { addKnowledge, deleteKnowledge } from "@/app/actions";
import { Empty } from "@/components/ui";
type Item = { id: number; title: string; kind: string; source: string; answer: string; n: number };
export function Knowledge({ agentId, items, hindi }: { agentId: number; items: Item[]; hindi: boolean }) {
  const [kind, setKind] = useState("faq"), [res, act, busy] = useActionState(addKnowledge.bind(null, agentId), null);
  return <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
    <section className="sheet order-2 xl:order-1">{items.length ? <ul className="divide-y divide-line">{items.map((k) => <li key={k.id} className="flex items-start justify-between gap-4 px-5 py-4"><div className="min-w-0"><p className="font-bold break-words">{k.title}</p><p className="line-clamp-2 text-mute">{k.answer}</p>{k.kind !== "faq" && <p className="hint">{k.kind === "website" ? k.source : "File"}, {k.n} {k.n === 1 ? "section" : "sections"}</p>}</div><form action={deleteKnowledge.bind(null, k.id)} onSubmit={(e) => { if (!confirm(`Remove “${k.title}”?`)) e.preventDefault(); }}><button className="btn btn-small" aria-label={`Remove ${k.title}`}>Remove</button></form></li>)}</ul> : <Empty title="Nothing here yet">Add questions, a file or a web page. Until then the receptionist offers a call back instead of answering.</Empty>}</section>
    <form action={act} className="sheet order-1 space-y-4 p-5 xl:order-2"><h2>Add knowledge</h2><p className="hint">Changes here apply to calls immediately.</p>
      <div className="inline-flex gap-1 rounded-ctl border border-line bg-sunken p-1" role="group" aria-label="Type of knowledge">{[["faq", "Question"], ["file", "File"], ["website", "Web page"]].map(([v, l]) => <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)} className={`rounded-ctl px-3 py-1 font-semibold ${kind === v ? "bg-card shadow-sm" : "text-mute hover:text-ink"}`}>{l}</button>)}</div>
      <input type="hidden" name="kind" value={kind} />
      {kind === "faq" && <><div><label className="lab" htmlFor="q">Question</label><input id="q" name="question" className="field" /></div><div><label className="lab" htmlFor="a">Answer</label><textarea id="a" name="answer" rows={3} className="field" /></div>{hindi && <div><label className="lab" htmlFor="h">Answer in Hindi (optional)</label><textarea id="h" name="answerHi" rows={3} className="field" /></div>}</>}
      {kind === "file" && <div><label className="lab" htmlFor="f">PDF, DOCX, TXT, MD or CSV, up to 10 MB</label><input id="f" type="file" name="file" accept=".pdf,.docx,.txt,.md,.csv" className="field" /></div>}
      {kind === "website" && <div><label className="lab" htmlFor="u">Page address</label><input id="u" name="url" className="field" placeholder="https://" /><p className="hint mt-1">Imports this one page, not the whole site.</p></div>}
      <button className="btn btn-main" disabled={busy}>{busy ? "Adding…" : "Add"}</button>{res && !busy && <p role="status" className={`font-semibold ${res.ok ? "text-good" : "text-bad"}`}>{res.message}</p>}</form></div>;
}
