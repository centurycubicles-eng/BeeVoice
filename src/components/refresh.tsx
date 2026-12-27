"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
/** Keeps a page current while it is on screen. */
export function Refresh({ every }: { every: number }) {
  const r = useRouter();
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) r.refresh(); }, every * 1000); return () => clearInterval(t); }, [r, every]);
  return null;
}
