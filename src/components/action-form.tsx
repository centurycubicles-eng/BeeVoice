"use client";
import { startTransition, useActionState, useId, type ReactNode } from "react";
import type { Result } from "@/app/actions";

type Act = (prev: Result | null, form: FormData) => Promise<Result>;
/** A form that shows what happened next to its button. */
export function ActionForm({ action, button, main, ask, children, className = "" }: { action: Act; button: string; main?: boolean; ask?: string; children?: ReactNode; className?: string }) {
  const [r, go, busy] = useActionState(action, null);
  // React clears a form after its action runs. Sending it by hand keeps what was typed when something needs correcting.
  return <form className={className} onSubmit={(e) => { e.preventDefault(); if (ask && !confirm(ask)) return; const f = new FormData(e.currentTarget); startTransition(() => go(f)); }}>{children}
    <div className="flex flex-wrap items-center gap-3 sm:col-span-full"><button className={`btn ${main ? "btn-main" : ""}`} disabled={busy}>{busy ? "Working…" : button}</button><p role="status" className={`font-semibold ${r?.ok ? "text-good" : "text-bad"}`}>{busy ? "" : r?.message}</p></div></form>;
}
export function Field({ label, hint, name, value, wide, ...p }: { label: string; hint?: string; name: string; value?: string | number; wide?: boolean; type?: string; placeholder?: string; inputMode?: "decimal" | "numeric"; required?: boolean; autoComplete?: string }) {
  const id = useId();
  return <div className={wide ? "sm:col-span-full" : ""}><label className="lab" htmlFor={id}>{label}</label><input id={id} name={name} defaultValue={value} className="field" autoComplete="off" {...p} />{hint && <p className="hint mt-1">{hint}</p>}</div>;
}
