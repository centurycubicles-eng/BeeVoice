import type { Turn } from "@/lib/types";
export function Line({ t, agent }: { t: Turn; agent: string }) {
  if (t.role === "action") return <li className={`border-l-2 py-0.5 pl-3 ${t.kind === "alert" ? "border-bad font-semibold text-bad" : "border-brand text-mute"}`}>{t.text}</li>;
  const caller = t.role === "caller";
  return <li className={`w-fit max-w-[85%] rounded-xl px-4 py-2 ${caller ? "ml-auto rounded-br-sm bg-brandsoft" : `rounded-bl-sm bg-sunken ${t.role === "staff" ? "border border-brandink" : ""}`}`}><span className="block text-[13px] font-semibold text-mute">{caller ? "Caller" : t.role === "staff" ? "Staff" : agent}{t.kind === "cut" ? ", interrupted" : ""}</span>{t.text}</li>;
}
