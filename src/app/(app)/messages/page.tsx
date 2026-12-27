import Link from "next/link";
import { retryMessage } from "@/app/actions";
import { Empty, Head, Tag } from "@/components/ui";
import { all } from "@/lib/db";
import { stamp } from "@/lib/time";
import type { Message } from "@/lib/types";
import { whatsappReady } from "@/lib/whatsapp";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Messages" };
export default async function Page() {
  const w = await workspace();
  const rows = await all<Message>(`SELECT * FROM messages WHERE ${w.inScope("agent_id")} ORDER BY id DESC LIMIT 200`);
  return <><Head title="WhatsApp messages" note={whatsappReady() ? "Confirmations go out through your WhatsApp account." : "WhatsApp isn't connected, so nothing is sent. This is what customers would receive."} />
    <div className="sheet">{rows.length ? <ul className="divide-y divide-line">{rows.map((m) => <li key={m.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"><div className="min-w-0"><p className="font-semibold">{m.to_phone}</p><p className="whitespace-pre-line">{m.body}</p>{m.error && <p className="mt-1 break-words text-bad">{m.error}</p>}{m.call_id && <Link className="link" href={`/calls/${m.call_id}`}>Open call</Link>}</div><div className="space-y-2 text-right"><Tag tone={m.status}>{m.status[0].toUpperCase() + m.status.slice(1)}</Tag><p className="text-[15px] text-mute">{stamp(m.created_at)}</p>{m.status === "failed" && <form action={retryMessage.bind(null, m.id)}><button className="btn btn-small">Try again</button></form>}</div></li>)}</ul> : <Empty title="No messages yet">Book an appointment on a test call to see its confirmation.</Empty>}</div></>;
}
