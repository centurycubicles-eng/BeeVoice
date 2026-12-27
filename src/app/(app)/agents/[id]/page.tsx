import Link from "next/link";
import { notFound } from "next/navigation";
import { restoreVersion } from "@/app/actions";
import { Head, Orb, Pick } from "@/components/ui";
import { all, getAgent } from "@/lib/db";
import { stamp } from "@/lib/time";
import { aiReady } from "@/lib/llm";
import { Editor } from "./editor";
import { Knowledge } from "./knowledge";
import { getBrand, workspace } from "@/lib/workspace";
export const metadata = { title: "Edit receptionist" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const id = Number((await params).id), tab = (await searchParams).tab ?? "", a = await getAgent(id);
  const w = await workspace("manager");
  if (!a || !(await w.owns(id))) notFound();
  const brand = await getBrand(a.brand_id);
  const items = tab === "knowledge" ? await all<{ id: number; title: string; kind: string; source: string; answer: string; n: number }>("SELECT k.id, k.title, k.kind, k.source, (SELECT answer FROM chunks WHERE knowledge_id = k.id ORDER BY id LIMIT 1) answer, (SELECT COUNT(*) FROM chunks WHERE knowledge_id = k.id) n FROM knowledge k WHERE k.agent_id = ? ORDER BY k.id DESC", id) : [];
  return <><Head title={<span className="flex items-center gap-4"><Orb size={52} brand={brand} /><span>{a.draft.agentName}</span></span>} note={a.published ? `${a.draft.businessName}. Version ${a.version} is published.` : "Not published yet. Before you publish, replace the example names under Bookings and add this business's own answers under Knowledge."}><Link className="btn" href={`/talk?agent=${id}&draft=1`}>Test the draft</Link></Head>
    <div className="mb-5"><Pick base={`/agents/${id}`} param="tab" value={tab} options={[["", "Setup"], ["knowledge", "Knowledge"], ["versions", "Versions"]]} /></div>
    {tab === "knowledge" ? <Knowledge agentId={id} hindi={a.draft.hindi} items={items} />
      : tab === "versions" ? <Versions id={id} current={a.version} /> : <Editor key={`${id}`} id={id} owner={w.owner} ai={aiReady()} initial={a.draft} />}</>;
}
async function Versions({ id, current }: { id: number; current: number }) {
  const v = await all<{ version: number; created_at: string }>("SELECT version, created_at FROM agent_versions WHERE agent_id = ? ORDER BY version DESC", id);
  if (!v.length) return <p className="text-mute">Versions appear here each time you publish.</p>;
  return <><p className="mb-3 text-mute">Restoring copies a version into the draft. Publish it to put it on calls. Knowledge isn't versioned.</p><ul className="sheet divide-y divide-line">{v.map((x) => <li key={x.version} className="flex items-center justify-between px-5 py-3"><span><b>Version {x.version}</b>{x.version === current && " (on calls now)"}<br /><span className="text-mute">Published {stamp(x.created_at)}</span></span><form action={restoreVersion.bind(null, id, x.version)}><button className="btn">Restore to draft</button></form></li>)}</ul></>;
}
