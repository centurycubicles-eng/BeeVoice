import { iso, one, run } from "./db";
import type { Message } from "./types";

export const whatsappReady = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID && process.env.WHATSAPP_TEMPLATE);

export async function queueMessage(m: { agentId: number; callId: number | null; to: string; body: string }) {
  const r = await run("INSERT INTO messages (agent_id, call_id, to_phone, body, status, created_at) VALUES (?,?,?,?,?,?)",
    m.agentId, m.callId, m.to, m.body, whatsappReady() ? "sending" : "simulated", iso());
  const id = r.lastInsertRowid;
  if (whatsappReady()) await deliver(id).catch((e) => console.error("WhatsApp delivery:", (e as Error).message));
  return id;
}

/** Business-initiated WhatsApp messages must use an approved template; ours has one body variable holding the text. */
export async function deliver(id: number) {
  const m = await one<Message>("SELECT * FROM messages WHERE id = ?", id);
  if (!m) return;
  try {
    const res = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v23.0"}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: m.to_phone.replace("+", ""), type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          // Template variables may not contain line breaks.
          components: [{ type: "body", parameters: [{ type: "text", text: m.body.replace(/\s*\n\s*/g, " | ") }] }],
        },
      }),
    });
    if (!res.ok) throw new Error(`WhatsApp returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await run("UPDATE messages SET status = 'sent', error = '' WHERE id = ?", id);
  } catch (e) {
    await run("UPDATE messages SET status = 'failed', error = ? WHERE id = ?", String((e as Error).message), id);
  }
}
