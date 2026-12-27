import { Building2, GraduationCap, Headset, Phone, Stethoscope } from "lucide-react";
import Link from "next/link";
import { createAgent } from "@/app/actions";
import { Empty, Head, Orb, Tag } from "@/components/ui";
import { listAgents } from "@/lib/db";
import { langName, languagesOf } from "@/lib/languages";
import { TEMPLATES } from "@/lib/templates";
import { listBrands, workspace } from "@/lib/workspace";
export const metadata = { title: "Receptionists" };
const ICON = { clinic: Stethoscope, realestate: Building2, education: GraduationCap, general: Headset };
export default async function Page({ searchParams }: { searchParams: Promise<{ limit?: string }> }) {
  const { limit } = await searchParams, w = await workspace("manager");
  const allBrands = await listBrands(), brandMap = new Map(allBrands.map((b) => [b.id, b]));
  const agents = (await listAgents()).filter((a) => w.all || a.brand_id === w.brand.id), customers = allBrands.filter((b) => !b.main);
  return <><Head title="Receptionists" note="Each one answers for a single business, with its own knowledge, hours and voice." />
    {limit && <p role="alert" className="mb-4 font-semibold text-bad">This customer's plan doesn't include another receptionist. <Link className="link" href="/billing">See the plan</Link></p>}
    {agents.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{agents.map((a) => <li key={a.id} className="sheet flex flex-col p-6"><div className="flex items-start justify-between"><Orb size={72} brand={brandMap.get(a.brand_id)} /><Tag tone={a.published ? "published" : "draft"}>{!a.published ? "Draft" : JSON.stringify(a.draft) !== JSON.stringify(a.published) ? "Published, with edits" : "Published"}</Tag></div>
      <h2 className="mt-6 text-[26px] leading-none">{a.draft.agentName}</h2><p className="mt-2 font-medium">{a.draft.businessName}</p><p className="text-mute">{new Intl.ListFormat("en").format(languagesOf(a.draft).map(langName))}</p>
      <div className="mt-6 flex gap-2"><Link className="btn flex-1" href={`/agents/${a.id}`}>Edit</Link><Link className="btn btn-main flex-1" href={`/talk?agent=${a.id}`}><Phone size={16} />Test call</Link></div></li>)}</ul> : <div className="sheet"><Empty title="No receptionists yet">Pick a template below to create the first one for {w.brand.name}.</Empty></div>}
    <form action={createAgent} className="mt-12"><div className="mb-4 flex flex-wrap items-end justify-between gap-4"><h2 className="text-[26px]">Add a receptionist</h2>
      {w.all ? customers.length > 0 && <div className="flex items-center gap-3"><label htmlFor="brand" className="font-semibold">Customer</label><select id="brand" name="brand" className="field w-60">{customers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div> : <input type="hidden" name="brand" value={w.brand.id} />}</div>
      {w.all && !customers.length ? <p><Link className="link" href="/branding">Add a customer</Link> first.</p> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(TEMPLATES).map(([k, t]) => { const Icon = ICON[k as keyof typeof ICON]; return <button key={k} name="industry" value={k} className="sheet flex flex-col items-start p-5 text-left transition-colors hover:border-brandink"><Icon size={22} strokeWidth={1.6} className="text-brandink" /><span className="mt-6 text-[17px] font-semibold">{t.label}</span><span className="mt-1 text-mute">{t.blurb}</span></button>; })}</div>}</form></>;
}
