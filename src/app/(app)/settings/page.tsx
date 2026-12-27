import { clearSamples } from "@/app/actions";
import { resendEmail, sendTestEmail } from "@/app/feature-actions";
import { ActionForm } from "@/components/action-form";
import { emailReady, linksWork, mayRetry, recentEmails } from "@/lib/email";
import { stamp } from "@/lib/time";
import { Confirm } from "@/components/confirm";
import { Head, Tag } from "@/components/ui";
import { one } from "@/lib/db";
import { aiModel, aiReady } from "@/lib/llm";
import { razorpayReady } from "@/lib/billing";
import { exotelReady, knowlarityReady } from "@/lib/phone";
import { baseUrl } from "@/lib/secrets";
import { googleReady } from "@/lib/sync";
import { liveVoiceOn, twilioReady } from "@/lib/twilio";
import { workspace } from "@/lib/workspace";
import { whatsappReady } from "@/lib/whatsapp";
export const metadata = { title: "Settings" };
export default async function Page() {
  const w = await workspace("owner"), mails = await recentEmails();
  const n = (await one<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE sample = 1"))!.n;
  const rows: [string, boolean, string, string][] = [
    ["AI conversation", aiReady(), `Replies come from ${aiModel()}. If it fails, the scripted receptionist takes over.`, "The scripted receptionist is answering. Add OPENAI_API_KEY for free-flowing conversation."],
    ["Twilio phone calls", twilioReady(), liveVoiceOn() ? "Calls use live voice, and callers can interrupt. Live voice also has to be switched on in your Twilio account." : "Calls use listen-then-answer mode.", "Add TWILIO_AUTH_TOKEN and PUBLIC_URL. Add TWILIO_ACCOUNT_SID as well to record calls."],
    ["Exotel phone calls", exotelReady(), "Calls use live voice. The setup steps are below.", "Add EXOTEL_STREAM_KEY, SARVAM_API_KEY and PUBLIC_URL. Sarvam provides the listening and speaking."],
    ["Knowlarity phone calls", knowlarityReady(), "Ready to try. Confirm the connection format with Knowlarity before using it with callers.", "Add KNOWLARITY_STREAM_KEY, SARVAM_API_KEY and PUBLIC_URL. Knowlarity doesn't publish its format, so confirm it with them first."],
    ["Google Calendar", googleReady(), "Each customer can connect a calendar from Connections.", "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET so customers can connect their calendars."],
    ["Email", emailReady(), linksWork() ? "Invites, password resets and invoices can be sent by email." : "Password resets and invoices can be sent. Invites wait until PUBLIC_URL is set, because their links only open on this computer.", "Add SMTP_HOST, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM from your mail provider to send invites, password resets and invoices."],
    ["Online payment", razorpayReady(), process.env.RAZORPAY_WEBHOOK_SECRET ? "Customers pay invoices through Razorpay." : "Customers can pay through Razorpay. Add RAZORPAY_WEBHOOK_SECRET too, or a payment is missed when someone closes the page early.", "Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET so customers can pay invoices online."],
    ["WhatsApp", whatsappReady(), "Confirmations are sent with your approved template.", "Confirmations are simulated. Add WHATSAPP_TOKEN, WHATSAPP_PHONE_ID and WHATSAPP_TEMPLATE to send them."],
  ];
  const base = baseUrl(), ws = base.replace(/^https?/, "wss"), steps: [string, [string, string][]][] = [
    ["Twilio", [["A call comes in (POST)", `${base}/api/twilio/voice`], ["Call status changes (POST)", `${base}/api/twilio/status`]]],
    ["Exotel", [["Voicebot applet", `${ws.replace("wss://", "wss://beevoice:YOUR_EXOTEL_STREAM_KEY@")}/voice/exotel`], ["Passthru applet, straight after it", `${base}/api/exotel/next?key=YOUR_EXOTEL_STREAM_KEY`], ["Connect applet, when Passthru succeeds", `${base}/api/exotel/connect?key=YOUR_EXOTEL_STREAM_KEY`]]],
    ["Knowlarity", [["Stream address", `${ws}/voice/knowlarity/YOUR_KNOWLARITY_STREAM_KEY`]]],
    ["Google", [["Authorised redirect address", `${base}/api/google/callback`]]],
    ["Razorpay", [["Webhook, for payment_link.paid", `${base}/api/razorpay/webhook`]]],
  ];
  return <><Head title="Settings" note="Connections are set in Vercel Environment Variables (or .env.local locally). Redeploy or restart after changing them." />
    <ul className="sheet divide-y divide-line">{rows.map(([t, on, yes, no]) => <li key={t} className="flex items-start justify-between gap-6 px-5 py-4"><div><h2>{t}</h2><p className="text-mute">{on ? yes : no}</p></div><Tag tone={on ? "connected" : "off"}>{on ? "Connected" : "Not set"}</Tag></li>)}</ul>
    <details className="sheet mt-6 px-5 py-4"><summary className="text-[17px] font-semibold">Addresses to enter at each provider</summary>{!process.env.PUBLIC_URL && !process.env.VERCEL_PROJECT_PRODUCTION_URL && <p className="mt-2 text-mute">These use this computer's address for now. They work for callers and payments once PUBLIC_URL is a public https address.</p>}{steps.map(([t, rows]) => <section key={t} className="mt-5"><h3>{t}</h3><dl className="mt-1 grid gap-2">{rows.map(([k, v]) => <div key={k}><dt className="text-mute">{k}</dt><dd><code className="text-[14px] break-all">{v}</code></dd></div>)}</dl></section>)}</details>
    {(emailReady() || !!mails.length) && <section className="sheet mt-6 overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"><div><h2>Email</h2><p className="text-mute">The latest 20, kept for 90 days.</p></div>{emailReady() && <ActionForm action={sendTestEmail} button={`Send a test to ${w.user.email}`} />}</div>
      {!!mails.length && <div className="overflow-x-auto border-t border-line"><table className="table"><thead><tr><th>To</th><th>Subject</th><th>When</th><th>Status</th></tr></thead><tbody>{mails.map((m) => <tr key={m.id}><td>{m.to_addr}</td><td>{m.subject}{m.error && <span className="block text-[14px] text-bad">{m.error}</span>}</td><td className="whitespace-nowrap">{stamp(m.sent_at ?? m.created_at)}</td><td><Tag>{m.status === "sent" ? "Sent" : m.status === "failed" ? "Failed" : "Waiting"}</Tag>{mayRetry(m) && emailReady() && <form action={resendEmail.bind(null, m.id)} className="mt-2"><button className="btn btn-small">Send again</button></form>}</td></tr>)}</tbody></table></div>}</section>}
    <section className="sheet mt-6 flex flex-wrap items-center justify-between gap-4 px-5 py-4"><div><h2>Sample data</h2><p className="text-mute">{n ? `${n} fictional calls, with their leads and appointments, fill the dashboard.` : "The sample calls are cleared."}</p></div>{n > 0 && <Confirm action={clearSamples} ask="Remove all sample calls, leads and appointments? This can't be undone.">Clear sample data</Confirm>}</section></>;
}
