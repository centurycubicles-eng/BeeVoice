import { brandOfAgent, canSee, currentUser } from "@/lib/auth";
import { startCall } from "@/lib/calls";
import type { Lang } from "@/lib/types";
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again to make a test call" }, { status: 401 });
  const b = await req.json();
  if (!canSee(user, await brandOfAgent(Number(b.agentId)))) return Response.json({ error: "Receptionist not found" }, { status: 404 });
  try { const { cfg, ...c } = await startCall({ agentId: Number(b.agentId), channel: "browser", draft: !!b.draft, lang: String(b.lang ?? "") as Lang }); return Response.json({ ...c, record: !!cfg.record }); }
  catch (e) { return Response.json({ error: (e as Error).message }, { status: 400 }); }
}
