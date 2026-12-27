// Runs the app and the phone connections together on one address: "npm run dev" or "npm start".
import { createServer } from "node:http";
const dev = process.argv[2] !== "start", port = Number(process.env.PORT || 3210), hostname = process.env.HOST || "127.0.0.1";
Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" });

async function main() {
  const { default: next } = await import("next");
  const app = next({ dev, hostname, port });
  await app.prepare(); // also reads .env.local
  const { startClock, voiceUpgrade } = await import("./src/phone");
  const handle = app.getRequestHandler();
  const server = createServer((req, res) => void handle(req, res));
  // Next adds its own listener for its live reload connection at the first request. This one takes only phone calls.
  server.on("upgrade", (req, socket, head) => { if (voiceUpgrade(req, socket, head)) socket.on("error", () => socket.destroy()); });
  server.on("error", (e) => { console.error(e.message); process.exit(1); });
  server.listen(port, hostname, () => { startClock(); void fetch(`http://${hostname}:${port}/mark.svg`).catch(() => {}); console.log(`BeeVoice is ready at http://localhost:${port}`); });
}
void main().catch((e) => { console.error(e); process.exit(1); });
