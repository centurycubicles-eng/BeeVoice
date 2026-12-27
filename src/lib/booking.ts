import { all, db, iso, one, run } from "./db";
import { onAppointment } from "./sync";
import type { AgentConfig, Appointment } from "./types";
import { addDays, dateLabel, fromMin, istString, time12, today, toMin, weekday } from "./time";

export function slotsFor(agentId: number, c: AgentConfig, resource: string, date: string): string[] {
  if (!c.openDays.includes(weekday(date)) || c.holidays.includes(date) || date < today()) return [];
  const taken = new Set(all<{ starts_at: string }>(
    "SELECT starts_at FROM appointments WHERE agent_id = ? AND resource = ? AND status = 'booked' AND starts_at LIKE ?", agentId, resource, date + "%").map((r) => r.starts_at));
  // Times marked busy in a connected Google Calendar.
  const busy = all<{ s: string; e: string }>("SELECT starts_at s, ends_at e FROM busy WHERE agent_id = ? AND resource = ? AND starts_at < ? AND ends_at > ?", agentId, resource, `${date} 24:00`, `${date} 00:00`);
  const nowStr = istString(), out: string[] = [];
  const step = Math.max(5, c.slotMinutes);
  for (let m = toMin(c.openTime); m + step <= toMin(c.closeTime); m += step) {
    const at = `${date} ${fromMin(m)}`;
    const end = `${date} ${fromMin(m + step)}`;
    if (at > nowStr && !taken.has(at) && !busy.some((b) => b.s < end && b.e > at)) out.push(fromMin(m));
  }
  return out;
}

export function nextOpenDay(agentId: number, c: AgentConfig, resource: string, from: string): string | null {
  for (let i = 0; i < 30; i++) { const d = addDays(from, i); if (slotsFor(agentId, c, resource, d).length) return d; }
  return null;
}

/** Up to three spread-out options, or the ones closest to a requested time. */
export function suggest(slots: string[], near?: string | null, part?: "am" | "pm" | null) {
  let s = slots;
  if (part) { const f = s.filter((t) => (part === "am" ? t < "12:00" : t >= "12:00")); if (f.length) s = f; }
  if (near) return [...s].sort((a, b) => Math.abs(toMin(a) - toMin(near)) - Math.abs(toMin(b) - toMin(near))).slice(0, 3).sort();
  if (s.length <= 3) return s;
  return [s[0], s[Math.floor(s.length / 2)], s[s.length - 1]];
}

export type BookInput = { agentId: number; callId: number | null; resource: string; date: string; time: string; name: string; phone: string; replaceId?: number };
export function book(c: AgentConfig, b: BookInput): { ok: true; id: number } | { ok: false; error: string } {
  try {
    const r = db().transaction(() => {
      if (!c.resources.some((r) => r.name === b.resource)) return { ok: false as const, error: "Unknown resource" };
      if (!slotsFor(b.agentId, c, b.resource, b.date).includes(b.time)) return { ok: false as const, error: "That slot is not available" };
      if (b.replaceId) run("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND agent_id = ?", b.replaceId, b.agentId);
      const r = run("INSERT INTO appointments (agent_id, call_id, name, phone, resource, starts_at, created_at) VALUES (?,?,?,?,?,?,?)",
        b.agentId, b.callId, b.name, b.phone, b.resource, `${b.date} ${b.time}`, iso());
      return { ok: true as const, id: Number(r.lastInsertRowid) };
    }).immediate();
    if (r.ok) { onAppointment(r.id); if (b.replaceId) onAppointment(b.replaceId); }
    return r;
  } catch (e) {
    if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") return { ok: false, error: "That slot was just taken" };
    throw e;
  }
}

/** Needs both phone and first name, so a caller cannot look up someone else's visit with a number alone. */
export function findBooking(agentId: number, phone: string, name: string) {
  const first = name.trim().split(/\s+/)[0].toLowerCase();
  return all<Appointment>("SELECT * FROM appointments WHERE agent_id = ? AND phone = ? AND status = 'booked' AND starts_at > ? ORDER BY starts_at", agentId, phone, istString())
    .find((a) => a.name.toLowerCase().split(/\s+/).includes(first));
}
export function cancelBooking(id: number) {
  const ok = run("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND status = 'booked'", id).changes > 0;
  if (ok) onAppointment(id);
  return ok;
}

export function confirmationText(c: AgentConfig, a: { name: string; resource: string; starts_at: string }, verb = "confirmed") {
  const [d, t] = a.starts_at.split(" ");
  return `Hello ${a.name}, your ${c.bookingNoun} with ${c.businessName} is ${verb}.\n${a.resource}\n${dateLabel(d)}, ${time12(t)}`;
}
export const getAppointment = (id: number) => one<Appointment>("SELECT * FROM appointments WHERE id = ?", id);
