import Link from "next/link";
import { Empty, Head } from "@/components/ui";
import { brandVars } from "@/lib/brand";
import { listAgents } from "@/lib/db";
import { languagesOf } from "@/lib/languages";
import { listBrands, workspace } from "@/lib/workspace";
import { Talk } from "./talk";
export const metadata = { title: "Test call" };
export default async function Page({ searchParams }: { searchParams: Promise<{ agent?: string; draft?: string }> }) {
  const q = await searchParams, w = await workspace();
  const brandMap = new Map((await listBrands()).map((b) => [b.id, b]));
  const agents = (await listAgents()).filter((a) => w.all || a.brand_id === w.brand.id).map((a) => ({ id: a.id, name: a.draft.agentName, business: a.draft.businessName, industry: a.industry, published: !!a.published, hindi: a.draft.hindi, langs: languagesOf(a.draft).filter((l) => l !== "hing"), voice: a.draft.voice, questions: Object.fromEntries(a.draft.questions.map((x) => [x.key, x.label])), look: brandVars(brandMap.get(a.brand_id) ?? w.brand) }));
  return <><Head title="Test call" note="Talk or type as a caller would. Bookings and leads made here are saved like real ones." />{agents.length ? <Talk key={w.brand.id} agents={agents} initial={Number(q.agent) || agents[0].id} initialDraft={q.draft === "1"} /> : <div className="sheet"><Empty title="No receptionist yet">{w.manager ? <><Link className="link" href="/agents">Add a receptionist</Link> to make a test call.</> : "Ask your manager to add one."}</Empty></div>}</>;
}
