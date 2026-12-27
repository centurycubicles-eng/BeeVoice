import { cancelAppointment } from "@/app/actions";
import { Confirm } from "@/components/confirm";
import { Empty, Head, Pick, Tag } from "@/components/ui";
import { all } from "@/lib/db";
import { dateLabel, istString, time12 } from "@/lib/time";
import type { Appointment } from "@/lib/types";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Appointments" };
export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const w = await workspace();
  const { show = "" } = await searchParams, t = istString();
  const where = show === "past" ? "p.status = 'booked' AND p.starts_at <= ? ORDER BY p.starts_at DESC" : show === "cancelled" ? "p.status = 'cancelled' AND ? != '' ORDER BY p.starts_at DESC" : "p.status = 'booked' AND p.starts_at > ? ORDER BY p.starts_at";
  const rows = (await all<Appointment & { draft: string }>(`SELECT p.*, a.draft FROM appointments p JOIN agents a ON a.id = p.agent_id WHERE ${w.inScope("p.agent_id")} AND ${where} LIMIT 300`, t))
    .map((r) => ({ ...r, agent: JSON.parse(r.draft).businessName as string }));
  const days = [...new Set(rows.map((r) => r.starts_at.slice(0, 10)))];
  return <><Head title="Appointments" note="Times are in India Standard Time." /><div className="mb-5"><Pick base="/appointments" param="show" value={show} options={[["", "Upcoming"], ["past", "Past"], ["cancelled", "Cancelled"]]} /></div>
    {!rows.length && <div className="sheet"><Empty title="No appointments here">Bookings made on calls appear in this list.</Empty></div>}
    {days.map((d) => <section key={d} className="mb-6"><h2 className="mb-2">{dateLabel(d)}</h2><ul className="sheet divide-y divide-line">{rows.filter((r) => r.starts_at.startsWith(d)).map((a) => <li key={a.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3"><b className="w-20 tabular-nums">{time12(a.starts_at.slice(11))}</b><div className="min-w-48 flex-1"><b>{a.name}</b> <a className="link" href={`tel:${a.phone}`}>{a.phone}</a><br /><span className="text-mute">{a.resource}, {a.agent}</span></div>{show === "" ? <Confirm action={cancelAppointment.bind(null, a.id)} ask={`Cancel ${a.name}'s booking?`}>Cancel booking</Confirm> : show === "cancelled" && <Tag>Cancelled</Tag>}</li>)}</ul></section>)}</>;
}
