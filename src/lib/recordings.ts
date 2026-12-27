import fs from "node:fs";
import path from "node:path";
import { all, isPg, iso, one, run } from "./db";
import { dataDir } from "./secrets";
import { now } from "./time";
import type { AgentConfig } from "./types";

const useDbStorage = () => isPg() || Boolean(process.env.VERCEL);
const dir = () => { const d = path.join(dataDir(), "recordings"); fs.mkdirSync(d, { recursive: true }); return d; };
export const recordingPath = (name: string) => path.join(dir(), path.basename(name));
export const isStored = (r: string) => /^\d+\.(wav|mp3|webm|mp4)$/.test(r);

export async function storeRecording(callId: number, ext: "wav" | "mp3" | "webm" | "mp4", bytes: Buffer) {
  const name = `${callId}.${ext}`;
  if (useDbStorage()) {
    await run("INSERT INTO recordings (call_id, ext, data, created_at) VALUES (?,?,?,?) ON CONFLICT(call_id) DO UPDATE SET ext = excluded.ext, data = excluded.data", callId, ext, bytes, iso());
  } else {
    fs.writeFileSync(recordingPath(name), bytes);
  }
  await run("UPDATE calls SET recording = ? WHERE id = ?", name, callId);
}

export async function readRecording(callId: number, name: string): Promise<{ bytes: Buffer; size: number } | null> {
  if (useDbStorage()) {
    const r = await one<{ data: Buffer }>("SELECT data FROM recordings WHERE call_id = ?", callId);
    if (!r?.data) return null;
    const bytes = Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data);
    return { bytes, size: bytes.length };
  }
  const file = recordingPath(name);
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  return { bytes, size: bytes.length };
}

export async function removeRecording(callId: number) {
  const r = (await one<{ recording: string }>("SELECT recording FROM calls WHERE id = ?", callId))?.recording;
  if (useDbStorage()) {
    await run("DELETE FROM recordings WHERE call_id = ?", callId);
  } else if (r && isStored(r)) {
    fs.rmSync(recordingPath(r), { force: true });
  }
  await run("UPDATE calls SET recording = 'removed' WHERE id = ?", callId);
}

let last = 0;
/** Recordings are kept for the number of days set on each receptionist when the call was made, 90 unless changed. */
export async function deleteOldRecordings(force = false) {
  if (!force && Date.now() - last < 3_600_000) return;
  last = Date.now();
  for (const c of await all<{ id: number; config: string; started_at: string }>("SELECT id, config, started_at FROM calls WHERE recording LIKE '%.%'")) {
    const days = (JSON.parse(c.config) as AgentConfig).recordDays || 90;
    if (+now() - +new Date(c.started_at) > days * 86_400_000) await removeRecording(c.id);
  }
}

export function wavHeader(bytes: number, rate: number, channels: number) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + bytes, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(bytes, 40);
  return h;
}
/** Writes both sides of a call to disk as it happens, then joins them: caller on the left, receptionist on the right. */
export class Recorder {
  private at = [0, 0]; private files: number[]; private names: string[]; private closed = false;
  constructor(private callId: number, private rate: number) {
    this.names = ["caller", "agent"].map((s) => recordingPath(`${callId}.${s}.part`));
    this.files = this.names.map((n) => fs.openSync(n, "w+"));
  }
  /** Caller audio arrives without gaps, so its length is the clock for both sides. */
  caller(b: Buffer) { this.write(0, b, this.at[0]); }
  agent(b: Buffer) { this.write(1, b, Math.max(this.at[1], this.at[0])); }
  private write(side: 0 | 1, b: Buffer, at: number) {
    if (this.closed || at > this.rate * 2 * 3600) return; // up to one hour
    fs.writeSync(this.files[side], b, 0, b.length, at); this.at[side] = at + b.length;
  }
  finish() {
    if (this.closed) return;
    this.closed = true;
    try {
      const len = Math.max(...this.at) & ~1, name = `${this.callId}.wav`, out = fs.openSync(recordingPath(name), "w"), STEP = 1 << 16;
      if (len) {
        fs.writeSync(out, wavHeader(len * 2, this.rate, 2));
        for (let p = 0; p < len; p += STEP) {
          const n = Math.min(STEP, len - p), l = Buffer.alloc(n), r = Buffer.alloc(n), mix = Buffer.alloc(n * 2);
          fs.readSync(this.files[0], l, 0, n, p); fs.readSync(this.files[1], r, 0, n, p);
          for (let i = 0; i < n; i += 2) { l.copy(mix, i * 2, i, i + 2); r.copy(mix, i * 2 + 2, i, i + 2); }
          fs.writeSync(out, mix);
        }
      }
      fs.closeSync(out);
      if (len) void run("UPDATE calls SET recording = ? WHERE id = ?", name, this.callId).catch((e) => console.error("Recording save:", (e as Error).message));
      else fs.rmSync(recordingPath(name), { force: true });
    } finally { this.files.forEach((f) => fs.closeSync(f)); this.names.forEach((n) => fs.rmSync(n, { force: true })); }
  }
}
