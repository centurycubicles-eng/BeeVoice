import { all } from "@/lib/db";
import type { Lead } from "@/lib/types";
import { currentUser } from "@/lib/auth";
import { workspace } from "@/lib/workspace";
// A leading =, +, - or @ would run as a formula in Excel, so those cells are prefixed with an apostrophe.
const cell = (v: string) => `"${(/^[=+\-@\t]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (user.role === "staff") return new Response("Only managers can download leads", { status: 403 });
  const rows = await all<Lead & { agent: string }>(`SELECT l.*, a.name agent FROM leads l JOIN agents a ON a.id = l.agent_id WHERE ${(await workspace()).inScope("l.agent_id")} ORDER BY l.created_at DESC`);
  const csv = [["Name", "Phone", "Requirement", "Score", "Status", "Receptionist", "Created"], ...rows.map((l) => [l.name, l.phone, l.requirement, l.score, l.status, l.agent, l.created_at])]
    .map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response("\uFEFF" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="beevoice-leads.csv"' } });
}
