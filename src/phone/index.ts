import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import { billFinishedMonths } from "../lib/billing";
import { closeStaleCalls } from "../lib/calls";
import { resumeEmails, runEmails } from "../lib/email";
import { exotelReady, knowlarityReady } from "../lib/phone";
import { sameText } from "../lib/secrets";
import { refreshAllBusy, resumeJobs, runJobs } from "../lib/sync";
import { twilioReady, twilioSigned, twilioUrl } from "../lib/twilio";
import { exotelLine, knowlarityLine } from "./audio-line";
import { twilioLine } from "./twilio-line";

const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
/** Takes over connections under /voice/. Returns false for anything else. */
export function voiceUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
  const path = (req.url ?? "").split("?")[0];
  if (!path.startsWith("/voice/")) return false;
  const accept = (line: (ws: import("ws").WebSocket) => void) => wss.handleUpgrade(req, socket, head, (ws) => { ws.on("error", (e) => console.error("Phone line:", e.message)); line(ws); });
  const sig = String(req.headers["x-twilio-signature"] ?? "");
  if (path === "/voice/twilio" && twilioReady() && ["ws", "http"].some((s) => twilioSigned(twilioUrl(path).replace(/^http/, s), {}, sig))) accept(twilioLine);
  else if (path === "/voice/exotel" && exotelReady() && sameText(Buffer.from(String(req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString(), `beevoice:${process.env.EXOTEL_STREAM_KEY}`)) accept(exotelLine);
  else if (path.startsWith("/voice/knowlarity/") && knowlarityReady() && sameText(path.slice(18), process.env.KNOWLARITY_STREAM_KEY!)) accept(knowlarityLine);
  else { socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); }
  return true;
}
/** Work that happens without anyone having a page open. */
export function startClock() {
  (globalThis as { __bvPhone?: boolean }).__bvPhone = true;
  const safely = (name: string, f: () => unknown) => async () => { try { await f(); } catch (e) { console.error(`${name}:`, (e as Error).message); } };
  void safely("Sync", resumeJobs)(); void safely("Email", resumeEmails)();
  const every = (ms: number, name: string, f: () => unknown) => { const g = safely(name, f); void g(); setInterval(g, ms); };
  every(5_000, "Sync", runJobs); every(5_000, "Email", runEmails); every(120_000, "Calendar", refreshAllBusy); every(600_000, "Billing", billFinishedMonths); every(300_000, "Calls", closeStaleCalls);
}
