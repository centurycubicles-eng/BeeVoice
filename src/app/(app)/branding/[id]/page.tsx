import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteBrand, openWorkspace } from "@/app/actions";
import { Confirm } from "@/components/confirm";
import { Head } from "@/components/ui";
import { one } from "@/lib/db";
import { canSee } from "@/lib/auth";
import { CopyLink } from "@/components/copy";
import { getBrand, workspace } from "@/lib/workspace";
import { BrandEditor } from "./editor";
export const metadata = { title: "Edit branding" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const w = await workspace("manager"), b = await getBrand(Number((await params).id)); if (!b || !canSee(w.user, b.id)) notFound();
  const used = await one("SELECT 1 FROM agents WHERE brand_id = ? UNION SELECT 1 FROM users WHERE brand_id = ?", b.id, b.id);
  const code = (await one<{ c: string }>("SELECT login_code c FROM brands WHERE id = ?", b.id))!.c;
  return <>{w.owner && <p className="mb-3"><Link className="link" href="/branding">All customers</Link></p>}<Head title={b.name} note={b.main ? "Your own brand, shown when you view all customers." : "This is how your whole team sees the dashboard and sign-in page."}>{w.owner && <form action={openWorkspace.bind(null, b.id)}><button className="btn">Open dashboard</button></form>}</Head>
    <BrandEditor key={b.id} brand={b} owner={w.owner} />
    {!b.main && <section className="sheet mt-3 p-6"><h2>Branded sign-in page</h2><p className="mt-1 mb-4 text-mute">Share this address with the team. It shows this logo and colour before they sign in.</p><CopyLink path={`/login?for=${code}`} /></section>}
    {w.owner && !b.main && <div className="mt-8 flex flex-wrap items-center gap-4"><p className="text-mute">{used ? "A customer with receptionists or people can't be removed." : "This customer has no receptionists or people."}</p>{!used && <Confirm action={deleteBrand.bind(null, b.id)} ask={`Remove ${b.name}? This can't be undone.`}>Remove customer</Confirm>}</div>}</>;
}
