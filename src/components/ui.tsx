import Link from "next/link";
import { langName } from "@/lib/languages";
import type { CSSProperties, ReactNode } from "react";
import { brandVars, initials, type Brand } from "@/lib/brand";

export function Head({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4"><div className="max-w-2xl"><h1>{title}</h1>{note && <p className="mt-2 text-mute">{note}</p>}</div>{children && <div className="flex flex-wrap items-center gap-2">{children}</div>}</header>;
}
const TONE: Record<string, string> = {
  booked: "bg-goodsoft text-good", won: "bg-goodsoft text-good", sent: "bg-goodsoft text-good", published: "bg-goodsoft text-good", connected: "bg-goodsoft text-good", paid: "bg-goodsoft text-good", live: "bg-badsoft text-bad", due: "bg-warnsoft text-warn", overdue: "bg-badsoft text-bad", problem: "bg-badsoft text-bad",
  lead: "bg-brandsoft text-brandink", warm: "bg-warnsoft text-warn", hot: "bg-badsoft text-bad", transferred: "bg-warnsoft text-warn", failed: "bg-badsoft text-bad", unhappy: "bg-badsoft text-bad", draft: "bg-warnsoft text-warn",
};
export const Tag = ({ children, tone }: { children: string; tone?: string }) => <span className={`tag ${TONE[tone ?? children.toLowerCase()] ?? "bg-sunken text-mute"}`}>{children}</span>;
export const Empty = ({ title, children }: { title: string; children: ReactNode }) => <div className="grid justify-items-center px-6 py-16 text-center"><Orb size={52} /><p className="display mt-5 text-[20px]">{title}</p><p className="mt-1 max-w-md text-mute">{children}</p></div>;
export const outcomeLabel = (o: string) => ({ booked: "Booked", lead: "Lead", answered: "Answered", transferred: "Transferred", cancelled: "Cancelled booking" } as Record<string, string>)[o] ?? "Enquiry";
export const langLabel = langName;
export function Pick({ base, param, value, options, others = "" }: { base: string; param: string; value: string; options: [string, string][]; others?: string }) {
  return <nav className="flex max-w-full gap-1 overflow-x-auto rounded-ctl border border-line bg-sunken p-1" aria-label={`Filter by ${param}`}>{options.map(([v, l]) => (
    <Link key={v} href={`${base}?${new URLSearchParams([...new URLSearchParams(others), ...(v ? [[param, v]] : [])] as string[][])}`} aria-current={v === value ? "true" : undefined}
      className={`rounded-ctl px-3.5 py-1 font-semibold whitespace-nowrap transition-colors ${v === value ? "bg-card text-ink shadow-sm" : "text-mute hover:text-ink"}`}>{l}</Link>))}</nav>;
}
/** Give it a customer to show that customer's colour; otherwise it takes the colour of the page. */
export function Orb({ size, state = "idle", brand }: { size: number; state?: string; brand?: Pick<Brand, "color" | "theme" | "corners"> }) {
  const v = brand ? brandVars(brand) : {};
  return <span aria-hidden className={`orb block ${size > 90 ? "orb-big" : ""}`} data-state={state} style={{ "--s": `${size}px`, ...(brand ? { "--brand": v["--brand"], "--orb-hi": v["--orb-hi"], "--orb-lo": v["--orb-lo"] } : {}) } as CSSProperties}><i /><i /></span>;
}
export function Logo({ brand, size = 36 }: { brand: Brand; size?: number }) {
  const v = brandVars(brand);
  return brand.has_logo
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`/api/logo/${brand.id}?v=${encodeURIComponent(brand.updated_at)}`} alt="" className="shrink-0 rounded-[10px] bg-white object-contain p-1" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-[10px] font-semibold" style={{ width: size, height: size, background: v["--brand"], color: v["--on-brand"], fontSize: size * 0.38 }}>{initials(brand.name)}</span>;
}
