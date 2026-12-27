import { iso, one, run } from "./db";
import { book, cancelBooking, confirmationText, getAppointment, type BookInput } from "./booking";
import { onLead } from "./sync";
import type { AgentConfig, Lead } from "./types";
import { queueMessage, whatsappReady } from "./whatsapp";

/** Everything the receptionist can do during a call. Both engines use these, so behaviour is the same with or without an AI key. */
export class Desk {
  log: { kind: string; text: string }[] = [];
  ended: null | "completed" | "transferred" = null;
  constructor(public callId: number, public agentId: number, public cfg: AgentConfig) {}

  async note(kind: string, text: string) {
    this.log.push({ kind, text });
    await run("INSERT INTO turns (call_id, role, text, kind, created_at) VALUES (?,?,?,?,?)", this.callId, "action", text, kind, iso());
  }
  private async outcome(o: string) {
    const rank = ["enquiry", "answered", "cancelled", "lead", "booked", "transferred"];
    const cur = (await one<{ outcome: string }>("SELECT outcome FROM calls WHERE id = ?", this.callId))!.outcome;
    if (rank.indexOf(o) > rank.indexOf(cur)) await run("UPDATE calls SET outcome = ? WHERE id = ?", o, this.callId);
  }
  async answered(title: string) { await this.outcome("answered"); await this.note("knowledge", `Answered from “${title}”`); }

  async saveLead(l: { name: string; phone: string; requirement: string; details?: Record<string, string>; score: Lead["score"]; quiet?: boolean }) {
    const old = await one<Lead>("SELECT * FROM leads WHERE call_id = ?", this.callId);
    const rank = { cold: 0, warm: 1, hot: 2 };
    if (old) {
      const req = l.requirement && !old.requirement.includes(l.requirement) ? [old.requirement, l.requirement].filter(Boolean).join("; ") : old.requirement;
      await run("UPDATE leads SET name = ?, phone = ?, requirement = ?, details = ?, score = ? WHERE id = ?", l.name || old.name, l.phone || old.phone, req,
        JSON.stringify({ ...JSON.parse(old.details), ...l.details }), rank[l.score] > rank[old.score] ? l.score : old.score, old.id);
    } else {
      await run("INSERT INTO leads (agent_id, call_id, name, phone, requirement, details, score, created_at) VALUES (?,?,?,?,?,?,?,?)",
        this.agentId, this.callId, l.name, l.phone, l.requirement, JSON.stringify(l.details ?? {}), l.score, iso());
    }
    await run("UPDATE calls SET caller_name = ?, caller_phone = CASE WHEN caller_phone = '' THEN ? ELSE caller_phone END WHERE id = ?", l.name, l.phone, this.callId);
    await this.outcome("lead");
    await onLead((await one<{ id: number }>("SELECT id FROM leads WHERE call_id = ?", this.callId))!.id);
    if (!l.quiet) await this.note("lead", `Saved ${l.name}, ${l.phone} as a ${l.score} lead`);
  }

  async book(b: Omit<BookInput, "agentId" | "callId">) {
    const r = await book(this.cfg, { ...b, agentId: this.agentId, callId: this.callId });
    if (!r.ok) return r;
    const a = (await getAppointment(r.id))!;
    await this.outcome("booked");
    await this.note("booking", `${b.replaceId ? "Moved" : "Booked"} ${b.resource}, ${b.date} at ${b.time}`);
    await this.saveLead({ name: b.name, phone: b.phone, requirement: `${this.cfg.bookingNoun[0].toUpperCase()}${this.cfg.bookingNoun.slice(1)}: ${b.resource}`, score: "hot", quiet: true });
    await this.message(b.phone, confirmationText(this.cfg, a, b.replaceId ? "rescheduled" : "confirmed"));
    return r;
  }
  async cancel(id: number) {
    const a = await getAppointment(id);
    if (!a || a.agent_id !== this.agentId || !(await cancelBooking(id))) return false;
    await this.outcome("cancelled");
    await this.note("booking", `Cancelled ${a.resource}, ${a.starts_at}`);
    await this.message(a.phone, confirmationText(this.cfg, a, "cancelled"));
    return true;
  }
  async message(to: string, body: string) {
    await queueMessage({ agentId: this.agentId, callId: this.callId, to, body });
    await this.note("whatsapp", `${whatsappReady() ? "WhatsApp message sent for delivery" : "Simulated WhatsApp message"} to ${to}`);
  }
  /** Returns false when no number is configured, so the caller is never promised a transfer that cannot happen. */
  async transfer(reason: string) {
    if (!this.cfg.transferNumber) return false;
    await this.outcome("transferred");
    await run("UPDATE calls SET reason = ? WHERE id = ?", reason, this.callId);
    await this.note("transfer", `Transferred to ${this.cfg.transferNumber}: ${reason}`);
    this.ended = "transferred";
    return true;
  }
  async flag(reason: string) {
    await run("UPDATE calls SET reason = ? WHERE id = ?", reason, this.callId);
    await this.note("alert", reason);
  }
  hangup() { this.ended ??= "completed"; }
}
