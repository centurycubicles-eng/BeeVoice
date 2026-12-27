"use client";
import { startTransition, useActionState } from "react";
import type { Result } from "@/app/auth-actions";
export type Field = { name: string; label: string; type?: string; auto?: string; hint?: string };
export function AuthForm({ action, fields, button }: { action: (p: Result | null, f: FormData) => Promise<Result>; fields: Field[]; button: string }) {
  const [r, act, busy] = useActionState(action, null);
  // onSubmit keeps what was typed when there is a mistake; the action prop lets the form work before scripts load.
  return <form action={act} onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form); startTransition(() => act(f)); }} className="grid gap-5">
    {fields.map((x) => <div key={x.name}><label className="lab" htmlFor={x.name}>{x.label}</label><input id={x.name} name={x.name} type={x.type ?? "text"} autoComplete={x.auto} required className="field" aria-describedby={x.hint ? x.name + "-hint" : undefined} />{x.hint && <p id={x.name + "-hint"} className="hint mt-1.5">{x.hint}</p>}</div>)}
    {r && <p role={r.ok ? "status" : "alert"} className={`font-semibold ${r.ok ? "text-good" : "text-bad"}`}>{r.message}</p>}
    <button className="btn btn-main min-h-12 text-[16px]" disabled={busy}>{busy ? "One moment…" : button}</button></form>;
}
