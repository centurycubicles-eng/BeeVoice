import { one, run } from "@/lib/db";
import { storeRecording } from "@/lib/recordings";
import { readTwilio, twilioAuth } from "@/lib/twilio";

export async function POST(req: Request) {
  const p = await readTwilio(req, "/api/twilio/recording");
  if (!p) return new Response("Forbidden", { status: 403 });
  const c = await one<{ id: number }>("SELECT id FROM calls WHERE external_id = ? AND recording = 'waiting'", p.CallSid);
  if (!c || p.RecordingStatus !== "completed" || !p.RecordingUrl?.startsWith("https://api.twilio.com/")) return new Response(null, { status: 204 });
  try {
    const r = await fetch(p.RecordingUrl + ".mp3", { headers: { Authorization: twilioAuth() }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`Twilio answered ${r.status}`);
    await storeRecording(c.id, "mp3", Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error("Recording could not be saved:", (e as Error).message); await run("UPDATE calls SET recording = 'failed' WHERE id = ?", c.id); }
  return new Response(null, { status: 204 });
}
