"use client";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
export function CopyLink({ path }: { path: string }) {
  const [url, setUrl] = useState(path), [done, setDone] = useState(false);
  useEffect(() => setUrl(location.origin + path), [path]);
  return <div className="flex gap-2"><input className="field min-w-0 flex-1" readOnly aria-label="Link" value={url} onFocus={(e) => e.target.select()} /><button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* the link stays selectable */ } }}>{done ? <><Check size={16} />Copied</> : <><Copy size={16} />Copy</>}</button></div>;
}
