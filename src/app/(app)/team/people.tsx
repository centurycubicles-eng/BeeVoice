"use client";
import { startTransition, useActionState, useState, useTransition } from "react";
import { addPerson, personLink, removePerson, type Result } from "@/app/auth-actions";
import { CopyLink } from "@/components/copy";

const Share = ({ r, hours }: { r: Result; hours: string }) => <div role="status" className="rounded-[min(var(--r),16px)] bg-brandsoft p-4"><p className="font-semibold">{r.emailed ? `Emailed to ${r.emailed}` : `Send this link to ${r.name}`}</p><p className="mt-0.5 mb-3 text-[14px] text-mute">{r.message} {r.emailed ? "You can also share the link yourself." : ""} It works once, for {hours}. You can&apos;t see it again after leaving this page.</p><CopyLink path={r.link!} /></div>;

export function AddPerson({ customers, roles, email }: { email: boolean; customers: { id: number; name: string }[] | null; roles: { id: string; label: string; can: string }[] }) {
  const [added, setAdded] = useState(0), [role, setRole] = useState(roles[0].id);
  const [r, act, busy] = useActionState(async (p: Result | null, f: FormData) => { const x = await addPerson(p, f); if (x.ok) setAdded((n) => n + 1); return x; }, null);
  return <form className="sheet grid gap-5 p-6" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }}><h2>Add a person</h2>
    <div><label className="lab" htmlFor="pn">Name</label><input key={`n${added}`} id="pn" name="name" className="field" required maxLength={80} autoComplete="off" /></div><div><label className="lab" htmlFor="pe">Email</label><input key={`e${added}`} id="pe" name="email" type="email" className="field" required autoComplete="off" /></div>
    <fieldset><legend className="lab">Role</legend><div className="grid gap-2">{roles.map((x) => <label key={x.id} className={`cursor-pointer rounded-ctl border px-4 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-brandink ${role === x.id ? "border-brandink bg-brandsoft" : "border-line hover:border-field"}`} style={{ borderRadius: "min(var(--r-s),14px)" }}><input type="radio" name="role" value={x.id} checked={role === x.id} onChange={() => setRole(x.id)} className="sr-only" /><b className="block leading-snug font-semibold">{x.label}</b><span className="text-[14px] text-mute">{x.can}</span></label>)}</div></fieldset>
    {customers && role !== "owner" && <div><label className="lab" htmlFor="pb">Customer</label><select id="pb" name="brand" className="field" required>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
    <button className="btn btn-main min-h-12" disabled={busy}>{busy ? "Adding…" : email ? "Add and send invite" : "Add and get link"}</button>
    {r && (r.ok ? <Share key={r.link} r={r} hours="7 days" /> : <p role="alert" className="font-semibold text-bad">{r.message}</p>)}</form>;
}
export function PersonActions({ id, name, joined }: { id: number; name: string; joined: boolean }) {
  const [r, setR] = useState<Result | null>(null), [busy, go] = useTransition();
  return <><div className="flex gap-2"><button className="btn btn-small" disabled={busy} onClick={() => go(async () => setR(await personLink(id)))}>{joined ? "Reset password" : "New link"}</button><button className="btn btn-small" disabled={busy} onClick={() => { if (confirm(`Remove ${name}? They'll be signed out immediately.`)) go(() => removePerson(id)); }} aria-label={`Remove ${name}`}>Remove</button></div>{r && <div className="basis-full">{r.ok ? <Share r={r} hours="24 hours" /> : <p role="alert" className="font-semibold text-bad">{r.message}</p>}</div>}</>;
}
