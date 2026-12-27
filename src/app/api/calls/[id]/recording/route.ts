import { brandOfAgent, canSee, currentUser } from "@/lib/auth";
import { getCall } from "@/lib/calls";
import { isStored, readRecording, storeRecording } from "@/lib/recordings";
import type { AgentConfig } from "@/lib/types";

type P = { params: Promise<{ id: string }> };
const TYPE: Record<string, string> = { wav: "audio/wav", mp3: "audio/mpeg", webm: "audio/webm", mp4: "audio/mp4" };
const none = () => new Response("Not found", { status: 404 });
async function find(params: P["params"]) { const user = await currentUser(), c = await getCall(Number((await params).id)); return user && c && canSee(user, await brandOfAgent(c.agent_id)) ? c : null; }

export async function GET(req: Request, { params }: P) {
  const c = await find(params);
  if (!c || !isStored(c.recording)) return none();
  const file = await readRecording(c.id, c.recording);
  if (!file?.size) return none();
  // Players ask for parts of the file when someone skips ahead.
  const m = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/), whole = !m || (!m[1] && !m[2]);
  const start = whole ? 0 : m[1] ? Number(m[1]) : Math.max(0, file.size - Number(m[2])), end = whole || !m[1] || !m[2] ? file.size - 1 : Math.min(file.size - 1, Number(m[2]));
  if (start > end || start >= file.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
  const slice = file.bytes.subarray(start, end + 1);
  return new Response(new Uint8Array(slice), { status: whole ? 200 : 206, headers: {
    "Content-Type": TYPE[c.recording.split(".")[1]], "Content-Length": String(slice.length), "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", ...(whole ? {} : { "Content-Range": `bytes ${start}-${end}/${file.size}` }) } });
}
/** Browser test calls send the caller's side of the sound here when they end. */
export async function PUT(req: Request, { params }: P) {
  const c = await find(params);
  if (!c || c.channel !== "browser" || c.recording || !(JSON.parse(c.config) as AgentConfig).record || Date.now() - +new Date(c.started_at) > 3 * 3_600_000) return none();
  if (Number(req.headers.get("content-length") ?? Infinity) > 25_000_000) return new Response("Too large", { status: 413 });
  const b = Buffer.from(await req.arrayBuffer());
  const ext = b.length > 12 && b.readUInt32BE(0) === 0x1a45dfa3 ? "webm" : b.subarray(4, 8).toString("latin1") === "ftyp" ? "mp4" : null;
  if (!ext || b.length > 25_000_000) return new Response("Not a recording", { status: 415 });
  await storeRecording(c.id, ext, b);
  return new Response(null, { status: 204 });
}
