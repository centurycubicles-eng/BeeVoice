import { brandOfAgent, canSee, currentUser } from "@/lib/auth";
import { getCall, getTurns, isTaken, lines } from "@/lib/calls";
import { iso, one, run } from "@/lib/db";

/** The live call screen asks for news here. While someone has taken over, asking also tells us they are still there. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again" }, { status: 401 });
  const id = Number((await params).id), c = await getCall(id);
  if (!c || !canSee(user, await brandOfAgent(c.agent_id))) return Response.json({ error: "Call not found" }, { status: 404 });
  const b = await req.json().catch(() => ({})), taken = await isTaken(id);
  if (taken && c.taken_by === user.id) await run("UPDATE calls SET taken_seen = ? WHERE id = ? AND taken_by = ?", iso(), id, user.id);
  return Response.json({
    status: c.status,
    turns: await getTurns(id, Number(b.after) || 0),
    mine: taken && c.taken_by === user.id,
    by: taken ? (await one<{ name: string }>("SELECT name FROM users WHERE id = ?", c.taken_by))?.name ?? "Someone" : null,
    canTake: c.channel === "browser" || lines.has(id),
  });
}
