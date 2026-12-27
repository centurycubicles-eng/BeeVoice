"use client";
import type { ReactNode } from "react";
export function Confirm({ action, ask, children }: { action: () => Promise<void>; ask: string; children: ReactNode }) {
  return <form action={action} onSubmit={(e) => { if (!confirm(ask)) e.preventDefault(); }}><button className="btn btn-small">{children}</button></form>;
}
