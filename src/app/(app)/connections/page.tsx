import Link from "next/link";
import { disconnect, retrySync, saveCalendars, saveHubspot, saveWebhook } from "@/app/feature-actions";
import { ActionForm, Field } from "@/components/action-form";
import { Confirm } from "@/components/confirm";
import { Empty, Head, Tag } from "@/components/ui";
import { all, listAgents } from "@/lib/db";
import { calendarKey, getLinks, googleReady, linkData, type Kind } from "@/lib/sync";
import { stamp } from "@/lib/time";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Connections" };
export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const w = await workspace("manager"), { google } = await searchParams;
  if (w.all) return <><Head title="Connections" note="Each customer connects their own calendar and CRM." /><div className="sheet"><Empty title="Choose a customer">Pick a customer from the menu at the top left to see or change their connections.</Empty></div></>;
  const b = w.brand.id, links = await getLinks(b), g = await linkData(b, "google"), hook = await linkData(b, "webhook");
  const failed = await all<{ kind: Kind; n: number }>("SELECT kind, COUNT(*) n FROM jobs WHERE brand_id = ? AND status = 'failed' GROUP BY kind", b);
  const rows = (await listAgents()).filter((a) => a.brand_id === b).flatMap((a) => [...new Set([...(a.published?.resources ?? []), ...a.draft.resources].map((r) => r.name))].map((r) => ({ key: calendarKey(a.id, r), label: `${r} (${a.draft.agentName})` })));
  const section = (kind: Kind, title: string, about: string, body: React.ReactNode) => { const l = links.find((x) => x.kind === kind), bad = failed.find((x) => x.kind === kind)?.n;
    return <section className="sheet p-6"><div className="flex items-start justify-between gap-6"><div className="max-w-xl"><h2>{title}</h2><p className="mt-1 text-mute">{about}</p></div><Tag tone={!l ? "off" : l.error ? "problem" : "connected"}>{!l ? "Not connected" : l.error ? "Needs attention" : "Connected"}</Tag></div>
      {l?.error && <p role="alert" className="mt-3 font-semibold text-bad">{l.error}</p>}{l?.synced_at && <p className="hint mt-2">Last updated {stamp(l.synced_at)}</p>}
      <div className="mt-5">{body}</div>
      {l && <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">{!!bad && <form action={retrySync.bind(null, b, kind)}><button className="btn btn-small">Send {bad} failed {bad === 1 ? "update" : "updates"} again</button></form>}<Confirm action={disconnect.bind(null, b, kind)} ask={`Disconnect ${title}? New bookings and leads won't be sent there.`}>Disconnect</Confirm></div>}</section>; };
  return <><Head title="Connections" note="Send bookings and leads to the tools your team already uses." />
    {google && google !== "ok" && <p role="alert" className="mb-4 font-semibold text-bad">{google}</p>}
    <div className="grid gap-3">
      {section("google", "Google Calendar", "Bookings appear in your calendar, and callers aren't offered times when the calendar is busy.",
        !googleReady() ? <p className="text-mute">{w.owner ? <>Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first. <Link className="link" href="/settings">See Settings</Link></> : "BeeVoice hasn't switched this on yet. Contact support."}</p>
        : <>{g && (rows.length ? <ActionForm action={saveCalendars.bind(null, b)} button="Save calendars" className="mb-5 grid gap-4 sm:grid-cols-2"><p className="hint sm:col-span-full">Leave a box empty to use the main calendar. For a separate one, paste its calendar ID from Google Calendar&apos;s settings.</p>{rows.map((r) => <Field key={r.key} name={`cal:${r.key}`} label={r.label} value={g.calendars[r.key] ?? ""} placeholder="Main calendar" />)}</ActionForm> : <p className="mb-5 text-mute">Add someone or something to book in the receptionist&apos;s setup first.</p>)}
          <a className={`btn ${g ? "" : "btn-main"}`} href={`/api/google/connect?brand=${b}`}>{g ? "Connect a different account" : "Connect Google Calendar"}</a></>)}
      {section("hubspot", "HubSpot", "Each lead is matched to a HubSpot contact by phone number, with a note saying what the caller wanted.",
        <ActionForm action={saveHubspot.bind(null, b)} button={links.some((l) => l.kind === "hubspot") ? "Replace token" : "Connect HubSpot"} className="grid max-w-xl gap-4"><Field name="token" type="password" label="Private app access token" autoComplete="new-password" hint="In HubSpot, create a private app that can read and write contacts. The token is stored encrypted and never shown again." /></ActionForm>)}
      {section("webhook", "Another CRM or tool", "Sends leads, bookings and finished calls to a web address. Works with Zoho, Zapier, Make and most CRMs.",
        <><ActionForm action={saveWebhook.bind(null, b)} button={hook ? "Save and test" : "Connect and test"} className="grid max-w-xl gap-4"><Field name="url" type="url" label="Webhook address" value={hook?.url} placeholder="https://" /></ActionForm>
          {hook && <details className="mt-4"><summary className="link">Check that messages come from BeeVoice</summary><p className="mt-2 text-mute">Every message has an X-BeeVoice-Signature header: the HMAC-SHA256 of its body, using this key.</p><code className="mt-2 block rounded-ctl bg-sunken px-3 py-2 break-all">{hook.secret}</code></details>}</>)}
    </div></>;
}
