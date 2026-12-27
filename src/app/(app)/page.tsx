import { ArrowUpRight, PhoneCall } from "lucide-react";
import Link from "next/link";
import { Bars } from "@/components/bars";
import { Empty, Orb, outcomeLabel, Tag } from "@/components/ui";
import { closeStaleCalls } from "@/lib/calls";
import { all, listAgents, one } from "@/lib/db";
import { addDays, duration, istString, shortDate, stamp, time12, today } from "@/lib/time";
import type { Appointment, Call } from "@/lib/types";
import { workspace } from "@/lib/workspace";

export default async function Overview() {
  await closeStaleCalls();
  const w = await workspace(), mine = w.inScope("agent_id");
  const from = addDays(today(), -13), since = new Date(from + "T00:00:00+05:30").toISOString();
  const s = (await one<Record<string, number>>(`SELECT COUNT(*) calls,
    SUM(CASE WHEN status = 'live' THEN 1 ELSE 0 END) live,
    SUM(CASE WHEN outcome = 'transferred' THEN 1 ELSE 0 END) moved,
    SUM(CASE WHEN outcome = 'booked' THEN 1 ELSE 0 END) booked,
    SUM(CASE WHEN outcome IN ('booked','lead') THEN 1 ELSE 0 END) won,
    AVG(CASE WHEN status != 'live' THEN duration END) avg
    FROM calls WHERE started_at >= ? AND ${mine}`, since))!;
  const l = (await one<Record<string, number>>(`SELECT COUNT(*) n, SUM(CASE WHEN score IN ('hot','warm') THEN 1 ELSE 0 END) q FROM leads WHERE created_at >= ? AND ${mine}`, since))!;
  const perDay = new Map<string, number>();
  for (const r of await all<{ started_at: string }>(`SELECT started_at FROM calls WHERE started_at >= ? AND ${mine}`, since)) {
    const d = istString(new Date(r.started_at)).slice(0, 10);
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  const days = Array.from({ length: 14 }, (_, i) => { const d = addDays(from, i); return { label: shortDate(d).split(", ")[1], n: perDay.get(d) ?? 0 }; });
  const recent = await all<Call & { agent: string }>(`SELECT c.*, a.name agent FROM calls c JOIN agents a ON a.id = c.agent_id WHERE ${mine} ORDER BY c.started_at DESC LIMIT 6`);
  const watch = await all<Call>(`SELECT * FROM calls WHERE (sentiment = 'negative' OR reason LIKE 'Possible emergency%') AND started_at >= ? AND ${mine} ORDER BY started_at DESC LIMIT 4`, since);
  const next = await all<Appointment>(`SELECT * FROM appointments WHERE status = 'booked' AND starts_at > ? AND ${mine} ORDER BY starts_at LIMIT 5`, istString());
  const pct = (n: number) => (s.calls ? `${Math.round((n / s.calls) * 100)}%` : "0%");
  const sample = await one(`SELECT 1 FROM calls WHERE sample = 1 AND ${mine} LIMIT 1`);
  const names = (await listAgents()).filter((a) => a.published && (w.all || a.brand_id === w.brand.id)).map((a) => a.published!.agentName);
  const who = names.length > 3 ? `${names.length} receptionists are` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are` : names.length ? `${names[0]} is` : "";
  const stats: [string, string, string][] = [["Leads captured", String(l.n), `${l.q ?? 0} qualified`], ["Appointments", String(s.booked ?? 0), "booked on calls"], ["Passed to staff", pct(s.moved ?? 0), `${s.moved ?? 0} calls`], ["Average call", duration(s.avg ?? 0), "minutes"]];
  return <>
    <section className="stage px-6 py-8 sm:px-10 sm:py-11">
      <div className="relative z-10 max-w-[620px] pr-24 sm:pr-0"><h1 className="text-[clamp(32px,4.6vw,56px)]">{who ? `${who} ready to answer.` : (w.manager ? "Publish a receptionist to start answering." : "No receptionist is answering yet.")}</h1>
        <p className="mt-4 max-w-md text-[17px] text-white/75">{s.calls} calls in the last 14 days, and {pct(s.won ?? 0)} became a lead or a booking.</p>
        <div className="mt-7 flex flex-wrap gap-3">{who ? <><Link href="/talk" className="btn btn-main min-h-12 px-6"><PhoneCall size={18} />Start a test call</Link><Link href="/calls" className="glass min-h-12 px-6">See all calls</Link></> : w.manager && <Link href="/agents" className="btn btn-main min-h-12 px-6">Set up a receptionist</Link>}</div></div>
      <div className="absolute -right-14 -bottom-16 sm:top-1/2 sm:right-14 sm:bottom-auto sm:-translate-y-1/2"><div className="hidden md:block"><Orb size={230} /></div><div className="md:hidden"><Orb size={150} /></div></div>
    </section>
    {sample && w.owner && <p className="mt-3 text-[14px] text-mute">These figures include fictional sample calls. <Link className="link" href="/settings">Clear them in Settings</Link></p>}
    <dl className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">{stats.map(([k, v, n]) => <div key={k} className="sheet px-5 py-5"><dt className="text-mute">{k}</dt><dd className="display mt-3 text-[clamp(34px,4vw,46px)] leading-none">{v}</dd><dd className="mt-2 text-[14px] text-mute">{n}</dd></div>)}</dl>
    <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
      <section className="sheet p-6"><h2 className="mb-6">Calls per day</h2><Bars data={days} /></section>
      <section className="sheet p-6"><h2 className="mb-3">Coming up</h2>{next.length ? <ul>{next.map((a) => <li key={a.id} className="flex items-center gap-4 border-b border-line py-3 last:border-0"><span className="grid w-12 shrink-0 justify-items-center rounded-[min(var(--r-s),12px)] bg-brandsoft py-1.5 leading-none text-brandink"><b className="text-[18px]">{+a.starts_at.slice(8, 10)}</b><span className="mt-1 text-[12px]">{shortDate(a.starts_at).split(" ").at(-1)}</span></span><span className="min-w-0 flex-1"><b className="block truncate font-semibold">{a.name}</b><span className="block truncate text-[14px] text-mute">{a.resource}</span></span><span className="whitespace-nowrap text-mute tabular-nums">{time12(a.starts_at.slice(11))}</span></li>)}</ul> : <p className="text-mute">No upcoming appointments.</p>}</section>
      <section className="sheet min-w-0 overflow-hidden"><div className="flex items-center justify-between px-6 pt-5 pb-2"><h2>Recent calls</h2><Link className="link inline-flex items-center gap-1" href="/calls">All calls<ArrowUpRight size={16} /></Link></div>
        {recent.length ? <ul>{recent.map((c) => <li key={c.id} className="grid gap-x-5 gap-y-1 border-b border-line px-6 py-3.5 last:border-0 sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-center"><span><Link className="font-semibold hover:text-brandink" href={`/calls/${c.id}`}>{c.caller_name || c.caller_phone || "Browser test"}</Link><span className="block text-[13px] text-mute">{stamp(c.started_at)}</span></span><span className="text-mute">{c.summary || "In progress"}</span><span><Tag tone={c.outcome}>{outcomeLabel(c.outcome)}</Tag></span></li>)}</ul> : <Empty title="No calls yet">Start a test call to hear your receptionist.</Empty>}</section>
      <section className="sheet p-6"><h2 className="mb-3">Needs a person</h2>{watch.length ? <ul>{watch.map((c) => <li key={c.id} className="border-b border-line py-3 last:border-0"><Link className="font-semibold hover:text-brandink" href={`/calls/${c.id}`}>{c.caller_name || c.caller_phone || "Browser test"}</Link><p className="text-mute">{c.reason || c.summary}</p></li>)}</ul> : <p className="text-mute">No unhappy or urgent calls.</p>}</section>
    </div></>;
}
