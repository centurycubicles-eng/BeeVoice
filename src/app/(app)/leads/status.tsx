"use client";
import { useTransition } from "react";
import { setLeadStatus } from "@/app/actions";
export function Status({ id, value, name }: { id: number; value: string; name: string }) {
  const [busy, go] = useTransition();
  return <select className="field w-32 py-1" aria-label={`Status for ${name}`} defaultValue={value} disabled={busy} onChange={(e) => { const v = e.target.value; go(() => setLeadStatus(id, v)); }}><option value="new">New</option><option value="contacted">Contacted</option><option value="won">Won</option><option value="lost">Lost</option></select>;
}
