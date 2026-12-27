import crypto from "node:crypto";
import { all, getAgent, iso, one, run, tx } from "./db";
import { baseUrl, seal, unseal } from "./secrets";
import { fromMin, istString, now, toMin } from "./time";
import type { Appointment, Call, Lead } from "./types";
import { checkPublic } from "./website";

export type Kind = "google" | "hubspot" | "webhook";
type Google = { refresh: string; access?: string; until?: number; email?: string; calendars: Record<string, string> };
type Hubspot = { token: string };
type Webhook = { url: string; secret: string };
type Data = { google: Google; hubspot: Hubspot; webhook: Webhook };
export type Link = { kind: Kind; error: string; synced_at: string | null };

export const getLinks = (brandId: number) => all<Link>("SELECT kind, error, synced_at FROM links WHERE brand_id = ?", brandId);
export async function linkData<K extends Kind>(brandId: number, kind: K): Promise<Data[K] | null> {
  const r = await one<{ data: string }>("SELECT data FROM links WHERE brand_id = ? AND kind = ?", brandId, kind);
  try { return r ? unseal<Data[K]>(r.data) : null; } catch { await linkError(brandId, kind, "The saved connection can't be read. Connect again."); return null; }
}
export const saveLink = <K extends Kind>(brandId: number, kind: K, data: Data[K]) =>
  run("INSERT INTO links (brand_id, kind, data) VALUES (?,?,?) ON CONFLICT(brand_id, kind) DO UPDATE SET data = excluded.data, error = ''", brandId, kind, seal(data));
const linkError = (brandId: number, kind: Kind, error: string) => run("UPDATE links SET error = ? WHERE brand_id = ? AND kind = ?", error.slice(0, 300), brandId, kind);
export async function removeLink(brandId: number, kind: Kind) {
  const g = kind === "google" ? await linkData(brandId, "google") : null;
  await tx(async () => {
    await run("DELETE FROM links WHERE brand_id = ? AND kind = ?", brandId, kind);
    await run("DELETE FROM jobs WHERE brand_id = ? AND kind = ?", brandId, kind);
    if (kind === "google") await run("DELETE FROM busy WHERE agent_id IN (SELECT id FROM agents WHERE brand_id = ?)", brandId);
  });
  if (g) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: g.refresh }), signal: AbortSignal.timeout(8000) }).catch(() => {});
}

// ---- what changed ----
async function queue(ref: "appointment" | "lead" | "call", id: number, agentId: number, kinds: Kind[], delay = 0) {
  const brand = (await one<{ b: number }>("SELECT brand_id b FROM agents WHERE id = ?", agentId))?.b;
  if (!brand) return;
  for (const l of await getLinks(brand)) if (kinds.includes(l.kind)) {
    const existing = await one<{ id: number }>("SELECT id FROM jobs WHERE brand_id = ? AND kind = ? AND ref = ? AND ref_id = ? AND status = 'waiting'", brand, l.kind, ref, id);
    const nextAt = new Date(+now() + delay).toISOString();
    if (existing) await run("UPDATE jobs SET next_at = ? WHERE id = ?", nextAt, existing.id);
    else await run("INSERT INTO jobs (brand_id, kind, ref, ref_id, next_at, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING", brand, l.kind, ref, id, nextAt, iso());
  }
}
export async function onAppointment(id: number) {
  const a = await one<Appointment>("SELECT * FROM appointments WHERE id = ?", id);
  if (!a || a.sample) return;
  // Our own event may still be in the copied calendar for a minute, so free the slot here as well.
  if (a.status !== "booked") await run("DELETE FROM busy WHERE agent_id = ? AND resource = ? AND starts_at = ?", a.agent_id, a.resource, a.starts_at);
  await queue("appointment", id, a.agent_id, ["google", "webhook"]);
}
export async function onLead(id: number) { const l = await one<Lead>("SELECT * FROM leads WHERE id = ?", id); if (l && !l.sample && l.phone) await queue("lead", id, l.agent_id, ["hubspot", "webhook"], 15_000); } // waits, because details often follow within seconds
export async function onCallEnded(id: number) { const c = await one<Call>("SELECT * FROM calls WHERE id = ?", id); if (c && !c.sample) await queue("call", id, c.agent_id, ["webhook"], 5_000); }

// ---- sending ----
async function api(url: string, init: RequestInit & { json?: unknown }, ok: number[] = []) {
  const { json, ...rest } = init;
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), ...rest, ...(json !== undefined ? { body: JSON.stringify(json), headers: { "Content-Type": "application/json", ...(rest.headers as Record<string, string>) } } : {}) });
  if (!r.ok && !ok.includes(r.status)) throw new Error(`${new URL(url).hostname} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? {} : await r.json().catch(() => ({}));
}
const running = new Set<string>();
export async function runJobs() {
  if (running.has("jobs")) return;
  running.add("jobs");
  try {
    for (const j of await all<{ id: number; brand_id: number; kind: Kind; ref: string; ref_id: number; tries: number }>("SELECT * FROM jobs WHERE status = 'waiting' AND next_at <= ? ORDER BY id LIMIT 20", iso())) {
      // Closed before sending, so a change made while it is being sent queues a new job.
      await run("UPDATE jobs SET status = 'sending', tries = tries + 1 WHERE id = ?", j.id);
      try {
        if (j.kind === "google") await sendGoogle(j.brand_id, j.ref_id); else if (j.kind === "hubspot") await sendHubspot(j.brand_id, j.ref_id); else await sendWebhook(j.brand_id, j.ref, j.ref_id, j.id);
        await run("UPDATE jobs SET status = 'done', error = '' WHERE id = ?", j.id);
        await run("UPDATE links SET error = '', synced_at = ? WHERE brand_id = ? AND kind = ?", iso(), j.brand_id, j.kind);
      } catch (e) {
        const m = (e as Error).message, again = j.tries < 6;
        const newer = await one("SELECT 1 FROM jobs WHERE brand_id = ? AND kind = ? AND ref = ? AND ref_id = ? AND status = 'waiting'", j.brand_id, j.kind, j.ref, j.ref_id);
        await run("UPDATE jobs SET status = ?, error = ?, next_at = ? WHERE id = ?", newer ? "done" : again ? "waiting" : "failed", m.slice(0, 300), new Date(+now() + 30_000 * 3 ** j.tries).toISOString(), j.id);
        await linkError(j.brand_id, j.kind, m);
      }
    }
    await run("DELETE FROM jobs WHERE status = 'done' AND created_at < ?", new Date(+now() - 7 * 86_400_000).toISOString());
  } finally { running.delete("jobs"); }
}
/** After a restart, anything that was half sent is sent again. Every send is safe to repeat. */
export async function resumeJobs() {
  for (const j of await all<{ id: number; brand_id: number; kind: Kind; ref: string; ref_id: number }>("SELECT id, brand_id, kind, ref, ref_id FROM jobs WHERE status = 'sending'")) {
    const dup = await one("SELECT 1 FROM jobs WHERE brand_id = ? AND kind = ? AND ref = ? AND ref_id = ? AND status = 'waiting'", j.brand_id, j.kind, j.ref, j.ref_id);
    if (!dup) await run("UPDATE jobs SET status = 'waiting' WHERE id = ?", j.id);
  }
}
export async function retryFailed(brandId: number, kind: Kind) {
  for (const j of await all<{ id: number; ref: string; ref_id: number }>("SELECT id, ref, ref_id FROM jobs WHERE status = 'failed' AND brand_id = ? AND kind = ?", brandId, kind)) {
    const dup = await one("SELECT 1 FROM jobs WHERE brand_id = ? AND kind = ? AND ref = ? AND ref_id = ? AND status = 'waiting'", brandId, kind, j.ref, j.ref_id);
    if (!dup) await run("UPDATE jobs SET status = 'waiting', tries = 0, next_at = ? WHERE id = ?", iso(), j.id);
  }
}

// ---- Google Calendar ----
export const googleReady = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const googleBack = () => baseUrl() + "/api/google/callback";
export const googleStartUrl = (state: string) => "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: googleBack(), response_type: "code", access_type: "offline", prompt: "consent", state,
  scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy",
});
const googleToken = (p: Record<string, string>) => api("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...p }) });
export async function connectGoogle(brandId: number, code: string) {
  const t = await googleToken({ grant_type: "authorization_code", code, redirect_uri: googleBack() });
  if (!t.refresh_token) throw new Error("Google didn't allow ongoing access. Try connecting again.");
  if (!String(t.scope).includes("calendar.events") || !String(t.scope).includes("calendar.freebusy")) throw new Error("Tick both calendar permissions on Google's screen, then connect again.");
  await saveLink(brandId, "google", { refresh: t.refresh_token, access: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000, calendars: (await linkData(brandId, "google"))?.calendars ?? {} });
  await refreshBusy(brandId);
}
async function google(brandId: number, path: string, init: RequestInit & { json?: unknown } = {}, ok: number[] = []) {
  const g = await linkData(brandId, "google");
  if (!g) throw new Error("Google Calendar isn't connected");
  if (!g.access || (g.until ?? 0) < Date.now()) {
    const t = await googleToken({ grant_type: "refresh_token", refresh_token: g.refresh }).catch((e: Error) => { throw new Error(/invalid_grant/.test(e.message) ? "Google access was withdrawn. Connect again." : e.message); });
    g.access = t.access_token; g.until = Date.now() + (t.expires_in - 60) * 1000;
    await run("UPDATE links SET data = ? WHERE brand_id = ? AND kind = 'google'", seal(g), brandId);
  }
  return api("https://www.googleapis.com/calendar/v3" + path, { ...init, headers: { Authorization: `Bearer ${g.access}` } }, ok);
}
export const calendarKey = (agentId: number, resource: string) => `${agentId}:${resource}`;
const calendarFor = async (brandId: number, agentId: number, resource: string) => (await linkData(brandId, "google"))?.calendars[calendarKey(agentId, resource)]?.trim() || "primary";
async function sendGoogle(brandId: number, id: number) {
  const a = await one<Appointment>("SELECT * FROM appointments WHERE id = ?", id), agent = a && (await getAgent(a.agent_id));
  if (!a || !agent) return;
  // A fixed id means sending twice can never create two events.
  const eventId = "bv" + crypto.createHash("sha256").update(`${baseUrl()}:${id}:${a.created_at}`).digest("hex").slice(0, 40), path = `/calendars/${encodeURIComponent(await calendarFor(brandId, a.agent_id, a.resource))}/events`;
  if (a.status === "cancelled") { await google(brandId, `${path}/${eventId}`, { method: "DELETE" }, [404, 410]); return; }
  const [date, time] = a.starts_at.split(" "), cfg = agent.published ?? agent.draft, at = (t: string) => ({ dateTime: `${date}T${t}:00+05:30`, timeZone: "Asia/Kolkata" });
  await google(brandId, path, { method: "POST", json: { id: eventId, summary: `${a.name}, ${a.resource}`, description: `Booked by ${cfg.agentName}, BeeVoice\nPhone: ${a.phone}`, start: at(time), end: at(fromMin(Math.min(1439, toMin(time) + cfg.slotMinutes))) } }, [409]);
}
/** Copies busy times for the next 30 days, so callers are never offered a time that is taken in Google Calendar. */
export async function refreshBusy(brandId: number) {
  try {
    const agentIds = await all<{ id: number }>("SELECT id FROM agents WHERE brand_id = ?", brandId);
    const rows: { agent: number; resource: string; cal: string }[] = [];
    for (const { id } of agentIds) {
      const a = (await getAgent(id))!, names = new Set([...(a.published?.resources ?? []), ...a.draft.resources].map((r) => r.name));
      for (const resource of names) rows.push({ agent: id, resource, cal: await calendarFor(brandId, id, resource) });
    }
    const cals = [...new Set(rows.map((r) => r.cal))];
    if (!cals.length) return;
    const from = now(), found: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }> = {};
    for (let i = 0; i < cals.length; i += 50) Object.assign(found, (await google(brandId, "/freeBusy", { method: "POST", json: { timeMin: from.toISOString(), timeMax: new Date(+from + 30 * 86_400_000).toISOString(), items: cals.slice(i, i + 50).map((id) => ({ id })) } })).calendars);
    await tx(async () => {
      for (const r of rows) {
        if (!found[r.cal] || found[r.cal].errors) continue; // keep the last good copy
        await run("DELETE FROM busy WHERE agent_id = ? AND resource = ?", r.agent, r.resource);
        for (const b of found[r.cal].busy ?? []) await run("INSERT INTO busy (agent_id, resource, starts_at, ends_at) VALUES (?,?,?,?)", r.agent, r.resource, istString(new Date(b.start)), istString(new Date(+new Date(b.end) + 59_999)));
      }
    });
    const bad = cals.filter((c) => !found[c] || found[c].errors);
    if (bad.length) throw new Error(`These calendars can't be read: ${bad.join(", ")}. Check the calendar ID and that it's shared with this Google account.`);
    await run("UPDATE links SET error = '', synced_at = ? WHERE brand_id = ? AND kind = 'google'", iso(), brandId);
  } catch (e) { await linkError(brandId, "google", (e as Error).message); }
}
export async function refreshAllBusy() {
  if (!googleReady() || running.has("busy")) return;
  running.add("busy");
  try { await Promise.all((await all<{ b: number }>("SELECT brand_id b FROM links WHERE kind = 'google'")).map((r) => refreshBusy(r.b))); } finally { running.delete("busy"); }
}

// ---- HubSpot ----
const HS = "https://api.hubapi.com/crm/v3/objects";
export async function checkHubspot(token: string) { await api(`${HS}/contacts?limit=1`, { headers: { Authorization: `Bearer ${token}` } }); }
async function sendHubspot(brandId: number, id: number) {
  const l = await one<Lead>("SELECT * FROM leads WHERE id = ?", id), key = await linkData(brandId, "hubspot");
  if (!l || !key) return;
  const headers = { Authorization: `Bearer ${key.token}` }, [first, ...rest] = l.name.trim().split(/\s+/);
  const found = await api(`${HS}/contacts/search`, { method: "POST", headers, json: { filterGroups: [{ filters: [{ propertyName: "phone", operator: "EQ", value: l.phone }] }], properties: ["phone"], limit: 1 } });
  const properties = { firstname: first ?? "", lastname: rest.join(" "), phone: l.phone };
  let contact: string = found.results?.[0]?.id;
  if (!contact) contact = (await api(`${HS}/contacts`, { method: "POST", headers, json: { properties } })).id;
  const details = Object.entries(JSON.parse(l.details) as Record<string, string>).map(([k, v]) => `${k}: ${v}`);
  await api(`${HS}/notes`, { method: "POST", headers, json: { properties: { hs_timestamp: iso(), hs_note_body: [`BeeVoice ${l.score} lead: ${l.requirement}`, ...details].join("\n").replace(/[<>&]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\n/g, "<br>") },
    associations: [{ to: { id: contact }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }] } });
}

// ---- any other CRM, through a webhook ----
export async function sendWebhook(brandId: number, ref: string, id: number, jobId = 0) {
  const w = await linkData(brandId, "webhook");
  if (!w) return;
  let data: unknown = { message: "BeeVoice can reach this address." };
  if (ref === "lead") { const l = await one<Lead>("SELECT * FROM leads WHERE id = ?", id); if (!l) return; data = { id, name: l.name, phone: l.phone, requirement: l.requirement, details: JSON.parse(l.details), score: l.score, status: l.status, created_at: l.created_at }; }
  if (ref === "appointment") { const a = await one<Appointment>("SELECT * FROM appointments WHERE id = ?", id); if (!a) return; data = { id, name: a.name, phone: a.phone, with: a.resource, starts_at: `${a.starts_at.replace(" ", "T")}:00+05:30`, status: a.status }; }
  if (ref === "call") { const c = await one<Call>("SELECT * FROM calls WHERE id = ?", id); if (!c) return; data = { id, phone: c.caller_phone, name: c.caller_name, language: c.language, outcome: c.outcome, summary: c.summary, started_at: c.started_at, seconds: c.duration }; }
  const body = JSON.stringify({ id: jobId, event: ref, data }), url = new URL(w.url);
  await checkPublic(url);
  const r = await fetch(url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), body,
    headers: { "Content-Type": "application/json", "X-BeeVoice-Signature": crypto.createHmac("sha256", w.secret).update(body).digest("hex") } });
  if (!r.ok) throw new Error(`Your address answered with ${r.status}`);
}
