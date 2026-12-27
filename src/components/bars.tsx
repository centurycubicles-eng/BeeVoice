"use client";
import { useState } from "react";
export function Bars({ data }: { data: { label: string; n: number }[] }) {
  const [at, setAt] = useState<number | null>(null);
  const peak = Math.max(...data.map((d) => d.n), 0), step = Math.max(1, Math.ceil(peak / 3)), top = step * 3;
  return <div>
    <div className="relative ml-7 h-56" onMouseLeave={() => setAt(null)}>
      {[0, 1, 2, 3].map((i) => <div key={i} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(i / 3) * 100}%` }}><span className="absolute -left-7 w-5 -translate-y-1/2 text-right text-[13px] text-mute tabular-nums">{i * step}</span></div>)}
      <div className="absolute inset-0 flex">{data.map((d, i) => <button key={i} type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} aria-label={`${d.label}: ${d.n} calls`} className="relative flex h-full flex-1 cursor-default items-end justify-center">
        <span className={`w-[min(28px,64%)] rounded-t-[4px] bg-brandink transition-opacity ${at !== null && at !== i ? "opacity-35" : ""}`} style={{ height: `${(d.n / top) * 100}%` }} />
        {at === i && <span className="pointer-events-none absolute z-10 rounded-lg bg-ink px-2.5 py-1 text-[13px] whitespace-nowrap text-panel" style={{ bottom: `calc(${(d.n / top) * 100}% + 8px)` }}>{d.label}: <b>{d.n}</b></span>}
      </button>)}</div>
    </div>
    <div className="ml-7 flex pt-2 text-center text-[13px] text-mute" aria-hidden>{data.map((d, i) => <span key={i} className="flex flex-1 justify-center overflow-visible whitespace-nowrap">{(data.length - 1 - i) % 3 === 0 ? d.label : ""}</span>)}</div>
    <details className="mt-3"><summary className="text-[14px] font-semibold text-brandink">Show as table</summary><table className="table mt-2"><thead><tr><th>Day</th><th>Calls</th></tr></thead><tbody>{data.map((d, i) => <tr key={i}><td>{d.label}</td><td>{d.n}</td></tr>)}</tbody></table></details>
  </div>;
}
