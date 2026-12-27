import Link from "next/link";
import { archivePlan, endPlan, setAutoInvoices, saveBuyer, savePlan, saveSeller, setPlan } from "@/app/feature-actions";
import { ActionForm, Field } from "@/components/action-form";
import { Confirm } from "@/components/confirm";
import { Empty, Head, Tag } from "@/components/ui";
import { buyer, getPlan, listInvoices, listPlans, razorpayReady, rupees, seller, usage, type Invoice, type Party, type Plan } from "@/lib/billing";
import { autoInvoices, emailReady } from "@/lib/email";
import { today } from "@/lib/time";
import { listBrands, workspace } from "@/lib/workspace";
export const metadata = { title: "Billing" };

const day = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"));
const state = (v: Invoice) => (v.status === "due" && v.due_on < today() ? "Overdue" : v.status === "due" ? "Due" : v.status === "paid" ? "Paid" : "Cancelled");
const PartyFields = ({ p }: { p: Party }) => <><Field name="name" label="Business name on invoices" value={p.name} /><Field name="gstin" label="GST number" value={p.gstin} hint="Leave empty if not registered for GST." /><Field wide name="address" label="Address" value={p.address} /><Field name="state" label="State" value={p.state} placeholder="Haryana" /><Field name="email" type="email" label="Billing email" value={p.email} /></>;
const PlanFields = ({ p }: { p?: Plan }) => <><Field name="name" label="Plan name" value={p?.name} /><Field name="price" inputMode="decimal" label="Price per month (₹)" value={p ? p.price / 100 : ""} /><Field name="minutes" inputMode="numeric" label="Phone minutes included" value={p?.minutes} /><Field name="extra" inputMode="decimal" label="Each extra minute (₹)" value={p ? p.extra / 100 : ""} /><Field name="agents" inputMode="numeric" label="Receptionists included" value={p?.agents} /></>;

function Invoices({ list, names }: { list: Invoice[]; names?: Map<number, string> }) {
  return <section className="mt-10"><h2 className="mb-4 text-[26px]">Invoices</h2><div className="sheet overflow-x-auto">{list.length ? <table className="table"><thead><tr><th>Invoice</th>{names && <th>Customer</th>}<th>Date</th><th>Due</th><th>Status</th><th className="text-right">Amount</th></tr></thead><tbody>{list.map((v) => <tr key={v.id}><td className="whitespace-nowrap"><Link className="link" href={`/billing/${v.id}`}>{v.number}</Link></td>{names && <td>{names.get(v.brand_id)}</td>}<td className="whitespace-nowrap">{day(v.issued_on)}</td><td className="whitespace-nowrap">{day(v.due_on)}</td><td><Tag>{state(v)}</Tag></td><td className="text-right tabular-nums">{rupees(v.total)}</td></tr>)}</tbody></table> : <Empty title="No invoices yet">An invoice is made when a plan starts, then every month.</Empty>}</div></section>;
}
function Meter({ used, of }: { used: number; of: number }) {
  const pct = of ? Math.min(100, (used / of) * 100) : 100, high = used >= of;
  return <div role="meter" aria-valuemin={0} aria-valuemax={of} aria-valuenow={Math.min(used, of)} aria-label="Phone minutes used" className="mt-3 h-2.5 overflow-hidden rounded-full bg-sunken"><div className={`h-full rounded-full ${high ? "bg-bad" : "bg-brand"}`} style={{ width: `${pct}%` }} /></div>;
}

export default async function Page() {
  const w = await workspace("manager"), plans = await listPlans();
  if (w.all) {
    const allBrands = await listBrands(), customers = allBrands.filter((b) => !b.main), s = await seller();
    const usages = new Map(await Promise.all(customers.map(async (b) => [b.id, await usage(b.id)] as const)));
    const autoOn = await autoInvoices();
    const invoices = await listInvoices(null);
    return <><Head title="Billing" note="Plans, usage and invoices for every customer. To choose a plan, open that customer from the menu at the top left." />
      {!razorpayReady() && <p className="mb-4 text-mute">Online payment is off until a Razorpay key is added. You can still make invoices and mark them as paid. <Link className="link" href="/settings">See Settings</Link></p>}
      <div className="sheet overflow-x-auto">{customers.length ? <table className="table"><thead><tr><th>Customer</th><th>Plan</th><th>Phone minutes used</th><th>Renews</th></tr></thead><tbody>{customers.map((b) => { const u = usages.get(b.id); return <tr key={b.id}><td className="font-semibold">{b.name}</td><td>{u ? <>{u.plan.name}, {rupees(u.plan.price)} a month</> : "No plan"}</td><td className="tabular-nums">{u ? <>{u.used} of {u.plan.minutes}{u.used >= u.plan.minutes && <> <Tag tone="warm">{u.sub.hard_stop ? "Stopped" : "Over"}</Tag></>}</> : "Not limited"}</td><td className="whitespace-nowrap">{u ? (u.sub.cancel_at_end ? `Ends ${day(u.sub.period_end)}` : day(u.sub.period_end)) : ""}</td></tr>; })}</tbody></table> : <Empty title="No customers yet"><Link className="link" href="/branding">Add a customer</Link> to start billing.</Empty>}</div>
      <section className="mt-10"><h2 className="mb-4 text-[26px]">Plans</h2><div className="grid gap-3 lg:grid-cols-2">{plans.map((p) => <details key={p.id} className="sheet p-5"><summary className="flex items-baseline justify-between gap-4"><span className="text-[17px] font-semibold">{p.name}</span><span className="text-right"><b>{rupees(p.price)}</b> <span className="text-mute">a month</span><span className="hint block">{p.minutes} minutes, then {rupees(p.extra)} each. {p.agents} {p.agents === 1 ? "receptionist" : "receptionists"}.</span></span></summary>
        <ActionForm action={savePlan.bind(null, p.id)} button="Save plan" className="mt-5 grid gap-4 sm:grid-cols-2"><PlanFields p={p} /><p className="hint sm:col-span-full">Customers already on this plan keep their current price until you move them.</p></ActionForm><div className="mt-3"><Confirm action={archivePlan.bind(null, p.id)} ask={`Stop offering ${p.name}? Customers already on it keep it.`}>Stop offering</Confirm></div></details>)}
        <details className="sheet p-5" open={!plans.length}><summary className="link">Add a plan</summary><ActionForm key={plans.length} action={savePlan.bind(null, 0)} button="Add plan" main className="mt-5 grid gap-4 sm:grid-cols-2"><PlanFields /></ActionForm></details></div></section>
      <section className="sheet mt-10 p-6"><h2>Your business details</h2><p className="mt-1 mb-5 text-mute">Printed on every invoice. GST is added only when your GST number is here: 9% CGST and 9% SGST within your state, 18% IGST outside it. Check the wording with your accountant.</p><ActionForm action={saveSeller} button="Save details" className="grid gap-4 sm:grid-cols-2"><PartyFields p={s} /></ActionForm></section>
      {emailReady() && <section className="sheet mt-3 flex flex-wrap items-center justify-between gap-4 p-6"><div className="max-w-xl"><h2>Email invoices automatically</h2><p className="mt-1 text-mute">{autoOn ? "On. New invoices and payment receipts go to each customer's billing email." : "Off. Open an invoice to email it yourself."}</p></div><form action={setAutoInvoices.bind(null, !autoOn)}><button className="btn">{autoOn ? "Turn off" : "Turn on"}</button></form></section>}
      <Invoices list={invoices} names={new Map(allBrands.map((b) => [b.id, b.name]))} /></>;
  }
  const b = w.brand.id, u = await usage(b), next = u?.sub.next_plan_id ? await getPlan(u.sub.next_plan_id) : null, choices = u && !plans.some((p) => p.id === u.plan.id) ? [u.plan, ...plans] : plans;
  const buyerParty = await buyer(b), invoices = await listInvoices(b);
  return <><Head title="Billing" note={u ? `Current month: ${day(u.sub.period_start)} to ${day(u.sub.period_end)}.` : undefined} />
    {u ? <section className="sheet grid gap-8 p-6 md:grid-cols-2"><div><p className="text-mute">Plan</p><p className="display mt-1 text-[28px] leading-tight">{u.plan.name}</p><p className="mt-1">{rupees(u.plan.price)} a month{u.plan.agents ? `, up to ${u.plan.agents} ${u.plan.agents === 1 ? "receptionist" : "receptionists"}` : ""}</p>
        <p className="mt-3 text-mute">{u.sub.cancel_at_end ? `Ends on ${day(u.sub.period_end)}.` : next ? `Changes to ${next.name} on ${day(u.sub.period_end)}.` : `Renews on ${day(u.sub.period_end)}.`}</p></div>
      <div><p className="text-mute">Phone minutes this month</p><p className="display mt-1 text-[28px] leading-tight tabular-nums">{u.used} <span className="text-mute">of {u.plan.minutes}</span></p><Meter used={u.used} of={u.plan.minutes} /><p className="mt-3 text-mute">{u.sub.hard_stop ? "At the limit, new calls go to your staff number, or hear a message to call later." : `After the limit, each minute costs ${rupees(u.plan.extra)}.`} Test calls are free. {u.over > 0 && !u.sub.hard_stop && <b className="text-ink">Extra so far: {rupees(u.over * u.plan.extra)}.</b>}</p></div></section>
      : <div className="sheet"><Empty title="No plan yet">{w.owner ? (plans.length ? "Choose a plan below. The first invoice is made straight away." : <><span>Add a plan first, from Billing in the all-customers view.</span></>) : "Contact BeeVoice to choose a plan."}</Empty></div>}
    {w.owner && !!choices.length && <section className="sheet mt-3 p-6"><h2 className="mb-4">{u ? "Change plan" : "Start a plan"}</h2><ActionForm key={`${u?.sub.plan_id}-${u?.sub.next_plan_id}`} action={setPlan.bind(null, b)} button={u ? "Save plan" : "Start plan and make invoice"} main ask={u ? undefined : `Start billing ${w.brand.name} from today?`} className="grid gap-4 sm:grid-cols-2">
      <div><label className="lab" htmlFor="plan">Plan</label><select id="plan" name="plan" className="field" defaultValue={next?.id ?? u?.plan.id}>{choices.map((p) => <option key={p.id} value={p.id}>{p.name}, {rupees(p.price)} a month</option>)}</select>{u && <p className="hint mt-1">A new plan starts at the next renewal.</p>}</div>
      <div><label className="lab" htmlFor="limit">When the minutes run out</label><select id="limit" name="limit" className="field" defaultValue={u?.sub.hard_stop ? "stop" : "charge"}><option value="charge">Keep answering and charge for extra minutes</option><option value="stop">Stop answering until the next month</option></select></div></ActionForm>
      {u && <form action={endPlan.bind(null, b, !u.sub.cancel_at_end)} className="mt-4 border-t border-line pt-4"><button className="btn btn-small">{u.sub.cancel_at_end ? "Keep the plan going" : `End the plan on ${day(u.sub.period_end)}`}</button></form>}</section>}
    <section className="sheet mt-3 p-6"><h2>Billing details</h2><p className="mt-1 mb-5 text-mute">Printed on invoices to {w.brand.name}.</p><ActionForm action={saveBuyer.bind(null, b)} button="Save details" className="grid gap-4 sm:grid-cols-2"><PartyFields p={buyerParty} /></ActionForm></section>
    <Invoices list={invoices} /></>;
}
