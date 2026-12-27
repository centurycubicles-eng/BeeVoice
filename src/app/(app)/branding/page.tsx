import Link from "next/link";
import { redirect } from "next/navigation";
import { openWorkspace } from "@/app/actions";
import { Head, Logo } from "@/components/ui";
import { all } from "@/lib/db";
import { listBrands, workspace } from "@/lib/workspace";
import { AddCustomer } from "./add";
export const metadata = { title: "Branding" };
export default async function Page() {
  const w = await workspace("manager");
  if (!w.owner) redirect(`/branding/${w.brand.id}`);
  const brands = await listBrands();
  const n = new Map((await all<{ b: number; n: number }>("SELECT brand_id b, COUNT(*) n FROM agents GROUP BY brand_id")).map((r) => [r.b, r.n]));
  return <><Head title="Customers and branding" note="Give each customer their own logo, colour and style. Open a customer to see the dashboard exactly as they would." />
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{brands.map((b) => <li key={b.id} className="sheet flex flex-col overflow-hidden"><div className="h-1.5" style={{ background: b.color }} /><div className="flex flex-1 flex-col p-6"><div className="flex items-center gap-4"><Logo brand={b} size={52} /><div className="min-w-0"><h2 className="truncate">{b.name}</h2><p className="text-mute">{b.main ? "Your own brand" : `${n.get(b.id) ?? 0} ${n.get(b.id) === 1 ? "receptionist" : "receptionists"}`}</p></div></div>
      <div className="mt-6 flex gap-2"><Link className="btn flex-1" href={`/branding/${b.id}`}>Edit branding</Link><form action={openWorkspace.bind(null, b.id)} className="flex-1"><button className="btn w-full">{b.main ? "View all" : "Open"}</button></form></div></div></li>)}</ul>
    <AddCustomer /></>;
}
