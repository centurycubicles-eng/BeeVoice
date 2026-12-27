import { hangUp } from "@/lib/calls";
import { one } from "@/lib/db";
import { readTwilio } from "@/lib/twilio";

export async function POST(req: Request) {
  const p = await readTwilio(req, "/api/twilio/status");
  if (!p) return new Response("Forbidden", { status: 403 });
  const c = await one<{ id: number }>("SELECT id FROM calls WHERE external_id = ?", p.CallSid);
  if (c && ["completed", "busy", "failed", "no-answer", "canceled"].includes(p.CallStatus)) await hangUp(c.id);
  return new Response(null, { status: 204 });
}
