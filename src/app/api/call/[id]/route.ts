import { brandOfAgent, canSee, currentUser } from "@/lib/auth";
import { cutShort, endCall, getCall, getTurns, isTaken, processTurn } from "@/lib/calls";
import { one } from "@/lib/db";
import { detectLang } from "@/lib/lang";
import { languagesOf } from "@/lib/languages";
import type { Lead } from "@/lib/types";

type P = { params: Promise<{ id: string }> };
async function find(params: P["params"]) {
  const user = await currentUser();
  if (!user) return { bad: Response.json({ error: "Sign in again to continue this call" }, { status: 401 }) };
  const call = await getCall(Number((await params).id));
  if (call?.channel !== "browser" || !canSee(user, await brandOfAgent(call.agent_id))) return { bad: Response.json({ error: "Call not found" }, { status: 404 }) };
  return { call };
}
/** Anything a staff member has said since the last look, so the browser can speak it. */
export async function GET(req: Request, { params }: P) {
  const { call, bad } = await find(params);
  if (!call) return bad;
  const langs = languagesOf(JSON.parse(call.config));
  const after = Number(new URL(req.url).searchParams.get("after")) || 0;
  return Response.json({
    status: call.status,
    taken: await isTaken(call.id),
    staff: (await getTurns(call.id, after)).filter((t) => t.role === "staff").map((t) => ({ id: t.id, text: t.text, lang: detectLang(t.text, call.language, langs) })),
  });
}
export async function POST(req: Request, { params }: P) {
  const { call, bad } = await find(params);
  if (!call) return bad;
  const id = call.id, b = await req.json();
  try {
    if (b.end) { await endCall(id); return Response.json({ ok: true }); }
    const text = String(b.text ?? "").trim().slice(0, 1000);
    if (!text) return Response.json({ error: "Say or type something first" }, { status: 400 });
    if (Number.isInteger(b.cutAt) && b.cutAt >= 0) { const last = (await getTurns(id)).filter((t) => t.role === "agent").at(-1); if (last) await cutShort(id, last.text.slice(0, b.cutAt)); }
    const r = await processTurn(id, text);
    const slots = JSON.parse((await getCall(id))!.state).slots as Record<string, string>;
    const lead = await one<Lead>("SELECT * FROM leads WHERE call_id = ?", id);
    return Response.json({ ...r, slots: lead ? { ...slots, name: lead.name, phone: lead.phone } : slots });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }); }
}
