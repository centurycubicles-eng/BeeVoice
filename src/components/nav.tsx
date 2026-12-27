"use client";
import { LogOut, UserCog, UserRound, BarChart3, BookUser, CalendarDays, Check, ChevronsUpDown, Headset, MessageCircle, MoreHorizontal, Palette, PhoneCall, Plug, ReceiptText, Settings2, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { openWorkspace } from "@/app/actions";
import { signOut } from "@/app/auth-actions";
import type { Brand } from "@/lib/brand";
import { Logo } from "./ui";

type Role = "owner" | "manager" | "staff";
const every: [string, string, LucideIcon, Role[]?][] = [["/", "Overview", BarChart3], ["/talk", "Test call", PhoneCall], ["/calls", "Calls", Headset], ["/leads", "Leads", BookUser], ["/appointments", "Appointments", CalendarDays], ["/messages", "Messages", MessageCircle], ["/agents", "Receptionists", Users, ["owner", "manager"]], ["/branding", "Branding", Palette, ["owner", "manager"]], ["/connections", "Connections", Plug, ["owner", "manager"]], ["/billing", "Billing", ReceiptText, ["owner", "manager"]], ["/team", "Team", UserCog, ["owner", "manager"]], ["/settings", "Settings", Settings2, ["owner"]]];
const itemsFor = (role: Role) => every.filter((i) => !i[3] || i[3].includes(role));
const roleName = { owner: "Owner", manager: "Manager", staff: "Staff" };
const active = (path: string, h: string) => (h === "/" ? path === "/" : path.startsWith(h));

export function Switcher({ brand, brands }: { brand: Brand; brands: Brand[] | null }) {
  if (!brands) return <div className="flex items-center gap-3 p-2"><Logo brand={brand} /><b className="min-w-0 truncate font-semibold">{brand.name}</b></div>;
  return <>
    <button popoverTarget="customers" className="flex w-full items-center gap-3 rounded-ctl p-2 text-left transition-colors hover:bg-sunken"><Logo brand={brand} /><span className="min-w-0 flex-1"><b className="block truncate leading-tight font-semibold">{brand.name}</b><span className="block text-[13px] leading-tight text-mute">{brand.main ? "All customers" : "Customer view"}</span></span><ChevronsUpDown size={16} className="text-mute" aria-label="Switch customer" /></button>
    <div key={brand.id} id="customers" popover="auto" className="fixed top-[74px] left-4 max-h-[70vh] w-72 overflow-y-auto rounded-box border border-line bg-card p-2 text-ink shadow-2xl">
      {brands.map((b) => <form key={b.id} action={openWorkspace.bind(null, b.id)}><button className="flex w-full items-center gap-3 rounded-ctl p-2 text-left hover:bg-sunken"><Logo brand={b} size={32} /><span className="min-w-0 flex-1"><span className="block truncate leading-tight font-semibold">{b.name}</span>{!!b.main && <span className="block text-[13px] leading-tight text-mute">All customers</span>}</span>{b.id === brand.id && <Check size={17} aria-label="Selected" />}</button></form>)}
      <Link href="/branding" className="mt-1 block border-t border-line px-2 pt-3 pb-1.5 link">Manage customers and branding</Link>
    </div></>;
}
export function Me({ name, role }: { name: string; role: Role }) {
  return <div className="flex items-center gap-1 border-t border-line pt-3"><Link href="/account" className="min-w-0 flex-1 rounded-ctl px-3 py-1.5 transition-colors hover:bg-sunken"><b className="block truncate leading-tight font-semibold">{name}</b><span className="text-[13px] text-mute">{roleName[role]}</span></Link><form action={signOut}><button className="grid size-10 place-items-center rounded-ctl text-mute transition-colors hover:bg-sunken hover:text-ink" aria-label="Sign out" title="Sign out"><LogOut size={18} /></button></form></div>;
}
export function Nav({ role }: { role: Role }) {
  const path = usePathname(), items = itemsFor(role);
  return <nav aria-label="Main" className="grid gap-0.5">{items.map(([h, l, Icon]) => { const on = active(path, h);
    return <Link key={h} href={h} aria-current={on ? "page" : undefined} className={`flex items-center gap-3 rounded-ctl px-3 py-2 font-medium transition-colors ${on ? "bg-brandsoft text-brandink" : "text-mute hover:bg-sunken hover:text-ink"}`}><Icon size={18} strokeWidth={on ? 2.2 : 1.8} />{l}</Link>; })}</nav>;
}
export function Dock({ role, name }: { role: Role; name: string }) {
  const path = usePathname(), items = itemsFor(role), main = ["/", "/calls", "/talk", "/leads"].map((h) => items.find((i) => i[0] === h)!), rest = items.filter((i) => !main.includes(i));
  const cell = "grid justify-items-center gap-0.5 rounded-xl py-1.5 text-[12px] font-medium";
  return <nav aria-label="Main" className="fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[22px] border border-line bg-card/95 p-1.5 shadow-2xl backdrop-blur-xl lg:hidden print:hidden">
    {main.map(([h, l, Icon]) => <Link key={h} href={h} aria-current={active(path, h) ? "page" : undefined} className={`${cell} ${active(path, h) ? "bg-brandsoft text-brandink" : "text-mute"}`}><Icon size={20} />{l}</Link>)}
    <button popoverTarget="more" className={`${cell} ${rest.some((i) => active(path, i[0])) ? "bg-brandsoft text-brandink" : "text-mute"}`}><MoreHorizontal size={20} />More</button>
    <div key={path} id="more" popover="auto" className="fixed right-3 bottom-24 w-60 rounded-box border border-line bg-card p-2 text-ink shadow-2xl">{rest.map(([h, l, Icon]) => <Link key={h} href={h} className="flex items-center gap-3 rounded-ctl px-3 py-2.5 font-medium hover:bg-sunken"><Icon size={18} />{l}</Link>)}<div className="mt-1 border-t border-line pt-1"><Link href="/account" className="flex items-center gap-3 rounded-ctl px-3 py-2.5 font-medium hover:bg-sunken"><UserRound size={18} /><span className="truncate">{name}</span></Link><form action={signOut}><button className="flex w-full items-center gap-3 rounded-ctl px-3 py-2.5 font-medium hover:bg-sunken"><LogOut size={18} />Sign out</button></form></div></div></nav>;
}
