import fs from "node:fs";
import { Readable } from "node:stream";
import { brandOfAgent, canSee, currentUser } from "@/lib/auth";
import { getCall } from "@/lib/calls";
import { isStored, recordingPath, storeRecording } from "@/lib/recordings";
import type { AgentConfig } from "@/lib/types";

type P = { params: Promise<{ id: string }> };
const TYPE: Record<string, string> = { wav: "audio/wav", mp3: "audio/mpeg", webm: "audio/webm", mp4: "audio/mp4" };
const none = () => new Response("Not found", { status: 404 });
async function find(params: P["params"]) { const user = await currentUser(), c = getCall(Number((await params).id)); return user && c && canSee(user, brandOfAgent(c.agent_id)) ? c : null; }

export async function GET(req: Request, { params }: P) {
  const c = await find(params);
  if (!c || !isStored(c.recording)) return none();
  const file = recordingPath(c.recording), size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (!size) return none();
  // Players ask for parts of the file when someone skips ahead.
  const m = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/), whole = !m || (!m[1] && !m[2]);
  const start = whole ? 0 : m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = whole || !m[1] || !m[2] ? size - 1 : Math.min(size - 1, Number(m[2]));
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, { status: whole ? 200 : 206, headers: {
    "Content-Type": TYPE[c.recording.split(".")[1]], "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", ...(whole ? {} : { "Content-Range": `bytes ${start}-${end}/${size}` }) } });
}
/** Browser test calls send the caller's side of the sound here when they end. */
export async function PUT(req: Request, { params }: P) {
  const c = await find(params);
  if (!c || c.channel !== "browser" || c.recording || !(JSON.parse(c.config) as AgentConfig).record || Date.now() - +new Date(c.started_at) > 3 * 3_600_000) return none();
  if (Number(req.headers.get("content-length") ?? Infinity) > 25_000_000) return new Response("Too large", { status: 413 });
  const b = Buffer.from(await req.arrayBuffer());
  const ext = b.length > 12 && b.readUInt32BE(0) === 0x1a45dfa3 ? "webm" : b.subarray(4, 8).toString("latin1") === "ftyp" ? "mp4" : null;
  if (!ext || b.length > 25_000_000) return new Response("Not a recording", { status: 415 });
  storeRecording(c.id, ext, b);
  return new Response(null, { status: 204 });
}
