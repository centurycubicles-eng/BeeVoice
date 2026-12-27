import { one } from "@/lib/db";
import { sameText } from "@/lib/secrets";
import type { AgentConfig, Call } from "@/lib/types";

/** Exotel asks what to do after our part of a call. "next" goes in a Passthru applet, "connect" in a Connect applet. */
export async function GET(req: Request, { params }: { params: Promise<{ step: string }> }) {
  const q = new URL(req.url).searchParams, { step } = await params;
  if (!sameText(q.get("key") ?? "", process.env.EXOTEL_STREAM_KEY ?? "")) return new Response("Forbidden", { status: 403 });
  const call = await one<Call>("SELECT * FROM calls WHERE external_id = ? AND provider = 'exotel'", q.get("CallSid") ?? "");
  const cfg = call && (JSON.parse(call.config) as AgentConfig), to = call?.status === "transferred" ? cfg!.transferNumber : "";
  if (step === "next") return to ? new Response("Transfer") : new Response(null, { status: 302, headers: { Location: "/" } });
  if (step === "connect" && to) return Response.json({ fetch_after_attempt: false, destination: { numbers: [to] }, record: false, max_ringing_duration: 45 });
  return new Response("Not found", { status: 404 });
}
