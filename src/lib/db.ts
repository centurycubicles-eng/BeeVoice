import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { Agent, AgentConfig } from "./types";
import { now } from "./time";
import { seed } from "./seed";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, industry TEXT NOT NULL,
  draft TEXT NOT NULL, published TEXT, version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_versions (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, config TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  title TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, knowledge_id INTEGER NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL, question TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL, answer_hi TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS chunks_agent ON chunks(agent_id);
CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  channel TEXT NOT NULL, external_id TEXT UNIQUE, caller_phone TEXT NOT NULL DEFAULT '', caller_name TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en', status TEXT NOT NULL DEFAULT 'live', outcome TEXT NOT NULL DEFAULT 'enquiry',
  reason TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', sentiment TEXT NOT NULL DEFAULT 'neutral',
  started_at TEXT NOT NULL, ended_at TEXT, duration INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT '{}', sample INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS calls_started ON calls(started_at);
CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY, call_id INTEGER NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  role TEXT NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS turns_call ON turns(call_id);
CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  call_id INTEGER REFERENCES calls(id) ON DELETE SET NULL, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  requirement TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', score TEXT NOT NULL DEFAULT 'cold',
  status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  call_id INTEGER REFERENCES calls(id) ON DELETE SET NULL, name TEXT NOT NULL, phone TEXT NOT NULL, resource TEXT NOT NULL,
  starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'booked', created_at TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS one_booking_per_slot ON appointments(agent_id, resource, starts_at) WHERE status = 'booked';
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  call_id INTEGER REFERENCES calls(id) ON DELETE SET NULL, to_phone TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
`;

/** Adds customers and branding to databases made before they existed, giving each existing receptionist its own customer. */
const LOOKS: Record<string, [color: string, theme: string, font: string, corners: string]> = {
  clinic: ["#0e8f7e", "light", "modern", "soft"], realestate: ["#c98a5b", "dark", "elegant", "sharp"], education: ["#3f5be6", "light", "rounded", "round"],
};
function migrate(d: Database.Database) {
  d.exec(`CREATE TABLE IF NOT EXISTS brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL, main INTEGER NOT NULL DEFAULT 0, color TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'light', font TEXT NOT NULL DEFAULT 'modern', corners TEXT NOT NULL DEFAULT 'soft', support TEXT NOT NULL DEFAULT '',
    powered INTEGER NOT NULL DEFAULT 1, logo BLOB, logo_type TEXT, updated_at TEXT NOT NULL)`);
  if (!(d.pragma("table_info(agents)") as { name: string }[]).some((c) => c.name === "brand_id")) d.exec("ALTER TABLE agents ADD COLUMN brand_id INTEGER REFERENCES brands(id)");
  d.exec(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','manager','staff')),
      brand_id INTEGER REFERENCES brands(id), password TEXT, created_at TEXT NOT NULL, last_login TEXT, CHECK ((role = 'owner') = (brand_id IS NULL)));
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS login_links (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS login_failures (email TEXT NOT NULL, at TEXT NOT NULL);`);
  // A random code for each customer's own sign-in page, so addresses do not reveal who the other customers are.
  if (!(d.pragma("table_info(brands)") as { name: string }[]).some((c) => c.name === "login_code")) d.exec("ALTER TABLE brands ADD COLUMN login_code TEXT");
  const column = (table: string, name: string, def: string) => { if (!(d.pragma(`table_info(${table})`) as { name: string }[]).some((c) => c.name === name)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`); };
  column("calls", "provider", "TEXT NOT NULL DEFAULT ''"); column("calls", "recording", "TEXT NOT NULL DEFAULT ''");
  column("calls", "taken_by", "INTEGER"); column("calls", "taken_seen", "TEXT");
  d.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS links (brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE, kind TEXT NOT NULL, data TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', synced_at TEXT, PRIMARY KEY (brand_id, kind));
    CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref TEXT NOT NULL, ref_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS one_waiting_job ON jobs(brand_id, kind, ref, ref_id) WHERE status = 'waiting';
    CREATE TABLE IF NOT EXISTS busy (agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE, resource TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS busy_resource ON busy(agent_id, resource);
    CREATE TABLE IF NOT EXISTS emails (id INTEGER PRIMARY KEY, brand_id INTEGER REFERENCES brands(id) ON DELETE CASCADE, kind TEXT NOT NULL, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, ref_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sent_at TEXT);
    CREATE INDEX IF NOT EXISTS emails_ref ON emails(kind, ref_id);
    CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, minutes INTEGER NOT NULL, extra INTEGER NOT NULL, agents INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS subscriptions (brand_id INTEGER PRIMARY KEY REFERENCES brands(id), plan_id INTEGER NOT NULL REFERENCES plans(id), next_plan_id INTEGER REFERENCES plans(id),
      started_on TEXT NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL, hard_stop INTEGER NOT NULL DEFAULT 0, cancel_at_end INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, brand_id INTEGER NOT NULL REFERENCES brands(id), number TEXT NOT NULL UNIQUE, issued_on TEXT NOT NULL, due_on TEXT NOT NULL,
      seller TEXT NOT NULL, buyer TEXT NOT NULL, items TEXT NOT NULL, subtotal INTEGER NOT NULL, taxes TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'due',
      paid_at TEXT, reference TEXT NOT NULL DEFAULT '', pay_id TEXT UNIQUE, pay_url TEXT);`);
  column("brands", "billing", "TEXT NOT NULL DEFAULT '{}'");
  const at = now().toISOString();
  const add = d.prepare("INSERT INTO brands (name, main, color, theme, font, corners, updated_at) VALUES (?,?,?,?,?,?,?)");
  if (!d.prepare("SELECT 1 FROM brands WHERE main = 1").get()) add.run("BeeVoice", 1, "#f5a623", "dark", "modern", "soft", at);
  for (const a of d.prepare("SELECT id, industry, draft FROM agents WHERE brand_id IS NULL").all() as { id: number; industry: string; draft: string }[]) {
    const look = LOOKS[a.industry] ?? ["#7a5cf0", "light", "modern", "soft"];
    d.prepare("UPDATE agents SET brand_id = ? WHERE id = ?").run(add.run(JSON.parse(a.draft).businessName, 0, ...look, at).lastInsertRowid, a.id);
  }
  // Last, so it also covers the customers created just above.
  d.exec("UPDATE brands SET login_code = lower(hex(randomblob(6))) WHERE login_code IS NULL");
}

const store = globalThis as unknown as { __beevoice?: Database.Database };

export function db(): Database.Database {
  if (store.__beevoice) return store.__beevoice;
  const file = process.env.BEEVOICE_DB || path.join(process.cwd(), "data", "beevoice.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file, { timeout: 5000 });
  d.pragma("journal_mode = WAL");
  d.pragma("foreign_keys = ON");
  // Several build/server workers can open a new file at once; the immediate lock makes seeding happen once.
  d.transaction(() => {
    d.exec(SCHEMA);
    if (!(d.prepare("SELECT 1 FROM agents LIMIT 1").get())) seed(d);
    migrate(d);
  }).immediate();
  return (store.__beevoice = d);
}

export const all = <T>(sql: string, ...p: unknown[]) => db().prepare(sql).all(...p) as T[];
export const one = <T>(sql: string, ...p: unknown[]) => db().prepare(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: unknown[]) => db().prepare(sql).run(...p);
export const iso = () => now().toISOString();

type Row = Omit<Agent, "draft" | "published"> & { draft: string; published: string | null };
const hydrate = (r: Row): Agent => ({ ...r, draft: JSON.parse(r.draft), published: r.published ? JSON.parse(r.published) : null });
export const listAgents = () => all<Row>("SELECT * FROM agents ORDER BY id").map(hydrate);
export const getAgent = (id: number) => { const r = one<Row>("SELECT * FROM agents WHERE id = ?", id); return r && hydrate(r); };

export function saveDraft(id: number, c: AgentConfig) {
  run("UPDATE agents SET name = ?, industry = ?, draft = ?, updated_at = ? WHERE id = ?", c.agentName, c.industry, JSON.stringify(c), iso(), id);
}
export function publish(id: number) {
  db().transaction(() => {
    const a = getAgent(id);
    if (!a) throw new Error("Agent not found");
    const v = (one<{ v: number }>("SELECT COALESCE(MAX(version),0) v FROM agent_versions WHERE agent_id = ?", id)!.v) + 1;
    run("INSERT INTO agent_versions (agent_id, version, config, created_at) VALUES (?,?,?,?)", id, v, JSON.stringify(a.draft), iso());
    run("UPDATE agents SET published = draft, version = ?, updated_at = ? WHERE id = ?", v, iso(), id);
  })();
}
