import Link from "next/link";
import { Empty, Head, Pick, Tag } from "@/components/ui";
import { all } from "@/lib/db";
import { stamp } from "@/lib/time";
import type { Lead } from "@/lib/types";
import { Status } from "./status";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Leads" };
export default async function Page({ searchParams }: { searchParams: Promise<{ score?: string }> }) {
  const w = await workspace();
  const { score = "" } = await searchParams;
  const rows = await all<Lead & { agent: string }>(`SELECT l.*, a.name agent FROM leads l JOIN agents a ON a.id = l.agent_id WHERE ${w.inScope("l.agent_id")} AND (? = '' OR l.score = ?) ORDER BY l.created_at DESC LIMIT 300`, score, score);
  return <><Head title="Leads" note="Hot means booked. Warm means contact details and requirements are complete. Cold means the caller was unsure.">{w.manager && <a className="btn" href="/api/leads">Download CSV</a>}</Head>
    <div className="mb-4"><Pick base="/leads" param="score" value={score} options={[["", "All"], ["hot", "Hot"], ["warm", "Warm"], ["cold", "Cold"]]} /></div>
    <div className="sheet overflow-x-auto">{rows.length ? <table className="table"><thead><tr><th>Name</th><th>Requirement</th><th>Score</th><th>Status</th><th>Captured by</th><th>Call</th></tr></thead><tbody>{rows.map((l) => <tr key={l.id}><td className="whitespace-nowrap"><b>{l.name}</b><br /><a className="link" href={`tel:${l.phone}`}>{l.phone}</a></td><td className="min-w-60">{l.requirement}</td><td><Tag tone={l.score}>{l.score[0].toUpperCase() + l.score.slice(1)}</Tag></td><td><Status id={l.id} value={l.status} name={l.name} /></td><td>{l.agent}</td><td className="whitespace-nowrap">{l.call_id ? <Link className="link" href={`/calls/${l.call_id}`}>{stamp(l.created_at)}</Link> : stamp(l.created_at)}</td></tr>)}</tbody></table> : <Empty title="No leads here">Callers who share their name and number appear in this list.</Empty>}</div></>;
}
