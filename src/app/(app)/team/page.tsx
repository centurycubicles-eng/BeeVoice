import { Head, Tag } from "@/components/ui";
import { canManage, listUsers, ROLES } from "@/lib/accounts";
import { emailReady, linksWork } from "@/lib/email";
import { stamp } from "@/lib/time";
import { listBrands, workspace } from "@/lib/workspace";
import { AddPerson, PersonActions } from "./people";
export const metadata = { title: "Team" };
export default async function Page() {
  const w = await workspace("manager"), brands = await listBrands(), users = await listUsers(w.all ? null : w.brand.id), names = new Map(brands.map((b) => [b.id, b.name]));
  return <><Head title="Team" note={w.all ? "Everyone who can sign in, across all customers." : `People who can sign in to ${w.brand.name}.`} />
    <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]"><section className="sheet">{users.length ? <ul className="divide-y divide-line">{users.map((u) => <li key={u.id} className="px-6 py-4"><div className="flex flex-wrap items-center gap-x-4 gap-y-3"><div className="min-w-0 flex-1 basis-56"><p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{u.name}{u.id === w.user.id && " (you)"}</b><Tag tone={u.role === "owner" ? "lead" : "off"}>{ROLES[u.role].label}</Tag>{!u.active && <Tag tone="draft">Hasn&apos;t joined yet</Tag>}</p><p className="break-words text-mute">{u.email}</p><p className="text-[14px] text-mute">{[w.all && u.brand_id ? names.get(u.brand_id) : "", u.last_login ? `Last signed in ${stamp(u.last_login)}` : ""].filter(Boolean).join(". ")}</p></div>{u.id !== w.user.id && canManage(w.user, u) && <PersonActions id={u.id} name={u.name} joined={!!u.active} />}</div></li>)}</ul> : <p className="px-6 py-10 text-center text-mute">Nobody from {w.brand.name} can sign in yet.</p>}</section>
      <AddPerson email={emailReady() && linksWork()} customers={w.all ? brands.filter((b) => !b.main).map((b) => ({ id: b.id, name: b.name })) : null} roles={(w.all ? ["manager", "staff", "owner"] as const : ["manager", "staff"] as const).map((r) => ({ id: r, ...ROLES[r] }))} /></div></>;
}
