import Link from "next/link";
import { Empty, Head, langLabel, outcomeLabel, Pick, Tag } from "@/components/ui";
import { Refresh } from "@/components/refresh";
import { closeStaleCalls } from "@/lib/calls";
import { all } from "@/lib/db";
import { duration, stamp } from "@/lib/time";
import type { Call } from "@/lib/types";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Calls" };
export default async function Page({ searchParams }: { searchParams: Promise<{ outcome?: string; q?: string }> }) {
  await closeStaleCalls();
  const w = await workspace();
  const { outcome = "", q = "" } = await searchParams, like = `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await all<Call & { agent: string }>(`SELECT c.*, a.name agent FROM calls c JOIN agents a ON a.id = c.agent_id WHERE ${w.inScope("c.agent_id")} AND (? = '' OR c.outcome = ?)
    AND (? = '' OR c.caller_name LIKE ? ESCAPE '\\' OR c.caller_phone LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM turns t WHERE t.call_id = c.id AND t.text LIKE ? ESCAPE '\\')) ORDER BY c.started_at DESC LIMIT 200`, outcome, outcome, q.trim(), like, like, like);
  return <><Head title="Calls" note="Every conversation, searchable word by word. Shows the latest 200." /><Refresh every={8} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Pick base="/calls" param="outcome" value={outcome} others={q ? `q=${encodeURIComponent(q)}` : ""} options={[["", "All"], ["booked", "Booked"], ["lead", "Leads"], ["answered", "Answered"], ["transferred", "Transferred"], ["enquiry", "Enquiry"]]} />
      <form className="flex gap-2">{outcome && <input type="hidden" name="outcome" value={outcome} />}<input className="field" type="search" name="q" defaultValue={q} aria-label="Search transcripts, names and numbers" placeholder="Search transcripts" /><button className="btn">Search</button></form></div>
    <div className="sheet overflow-x-auto">{rows.length ? <table className="table"><thead><tr><th>Caller</th><th>Summary</th><th>Outcome</th><th>Answered by</th><th>Language</th><th>Length</th></tr></thead><tbody>{rows.map((c) => <tr key={c.id}><td className="whitespace-nowrap"><Link className="link" href={`/calls/${c.id}`}>{c.caller_name || c.caller_phone || "Browser test"}</Link><br /><span className="text-[15px] text-mute">{stamp(c.started_at)}</span></td><td className="min-w-72">{c.summary || "In progress"}</td><td><Tag tone={c.outcome}>{outcomeLabel(c.outcome)}</Tag>{c.sentiment === "negative" && <><br /><Tag tone="unhappy">Unhappy</Tag></>}</td><td>{c.agent}</td><td>{langLabel(c.language)}</td><td className="tabular-nums whitespace-nowrap">{c.status === "live" ? <Link href={`/calls/${c.id}`}><Tag>Live</Tag></Link> : duration(c.duration)}</td></tr>)}</tbody></table> : <Empty title="No calls match">Try another filter or search word.</Empty>}</div></>;
}
