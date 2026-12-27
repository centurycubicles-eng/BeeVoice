import Link from "next/link";
import { notFound } from "next/navigation";
import { Head, langLabel, outcomeLabel, Tag } from "@/components/ui";
import { getCall, getTurns } from "@/lib/calls";
import { getAgent } from "@/lib/db";
import { duration, stamp } from "@/lib/time";
import { isStored } from "@/lib/recordings";
import type { AgentConfig } from "@/lib/types";
import { workspace } from "@/lib/workspace";
import { deleteRecording } from "@/app/feature-actions";
import { Confirm } from "@/components/confirm";
import { Line } from "./line";
import { LiveCall } from "./live";
export const metadata = { title: "Call" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const c = await getCall(Number((await params).id)), w = await workspace(); if (!c || !(await w.owns(c.agent_id))) notFound();
  const agent = (await getAgent(c.agent_id))!, turns = await getTurns(c.id), cfg: AgentConfig = { ...agent.draft, ...JSON.parse(c.config || "{}") }, stored = isStored(c.recording);
  const facts = [["Phone", c.caller_phone || "Not given"], ["Answered by", agent.name], ["Language", langLabel(c.language)], ["Length", c.status === "live" ? "Live" : duration(c.duration)], ["Mood", c.sentiment[0].toUpperCase() + c.sentiment.slice(1)], ["Came in by", c.channel === "phone" ? { exotel: "Phone, Exotel", knowlarity: "Phone, Knowlarity" }[c.provider] ?? "Phone, Twilio" : "Browser test"]];
  return <><p className="mb-2"><Link className="link" href="/calls">Back to calls</Link></p><Head title={c.caller_name || c.caller_phone || "Browser test"} note={`${stamp(c.started_at)}${c.sample ? ". Fictional sample call." : ""}`}><Tag tone={c.outcome}>{outcomeLabel(c.outcome)}</Tag></Head>
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]"><div className="min-w-0 space-y-3">{c.recording && <section className="sheet flex flex-wrap items-center gap-x-5 gap-y-3 p-5"><h2>Recording</h2>
        {stored ? <><audio controls preload="metadata" src={`/api/calls/${c.id}/recording`} className="min-w-0 flex-1" aria-label="Call recording" />{w.manager && <Confirm action={deleteRecording.bind(null, c.id)} ask="Delete this recording? The transcript stays. This can't be undone.">Delete</Confirm>}{c.channel === "browser" && <p className="hint w-full">Test calls record the caller&apos;s microphone only.</p>}</> : <p className="text-mute">{({ waiting: "The recording appears here a minute or so after the call.", failed: "This call couldn't be recorded." } as Record<string, string>)[c.recording] ?? "This recording was deleted."}</p>}</section>}
      {c.status === "live" ? <LiveCall id={c.id} agent={cfg.agentName} first={turns} phone={c.channel === "phone"} transferTo={!!cfg.transferNumber} /> : <section className="sheet p-5"><h2 className="mb-4">Transcript</h2><ol className="space-y-3">{turns.map((t) => <Line key={t.id} t={t} agent={cfg.agentName} />)}</ol></section>}</div>
      <aside className="sheet p-5"><h2>Summary</h2><p className="mt-1">{c.summary || "The call is still in progress."}</p>{c.reason && <p className="mt-2 font-semibold">{c.reason}</p>}<dl className="mt-4">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-mute">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}</dl></aside></div></>;
}
