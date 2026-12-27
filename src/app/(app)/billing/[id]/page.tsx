import Link from "next/link";
import { notFound } from "next/navigation";
import { emailInvoice, payInvoice, settleInvoice } from "@/app/feature-actions";
import { ActionForm, Field } from "@/components/action-form";
import { Refresh } from "@/components/refresh";
import { Tag } from "@/components/ui";
import { canSee } from "@/lib/auth";
import { getInvoice, razorpayReady, rupees, type Party } from "@/lib/billing";
import { billingEmail, emailReady, recentFor } from "@/lib/email";
import { stamp, today } from "@/lib/time";
import { workspace } from "@/lib/workspace";
import { Print } from "../print";
export const metadata = { title: "Invoice" };
const Who = ({ title, p }: { title: string; p: Party }) => <div><h2 className="text-[15px] text-mute">{title}</h2><p className="mt-1 font-semibold">{p.name || "BeeVoice AI"}</p>{p.address && <p className="whitespace-pre-line">{p.address}</p>}{p.state && <p>{p.state}</p>}{p.gstin && <p>GSTIN {p.gstin}</p>}{p.email && <p>{p.email}</p>}</div>;
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const w = await workspace("manager"), v = await getInvoice(Number((await params).id));
  if (!v || !canSee(w.user, v.brand_id) || (!w.all && v.brand_id !== w.brand.id)) notFound();
  const to = await billingEmail(v), sent = await recentFor(v.id);
  const row = (k: string, n: number, bold = false) => <tr key={k}><td colSpan={3} className={`text-right ${bold ? "font-semibold" : ""}`}>{k}</td><td className={`text-right tabular-nums ${bold ? "font-semibold" : ""}`}>{rupees(n)}</td></tr>;
  return <><p className="mb-3 print:hidden"><Link className="link" href="/billing">Back to billing</Link></p>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden"><div className="flex items-center gap-3"><h1 className="text-[30px]">Invoice {v.number}</h1><Tag tone={v.status}>{v.status === "due" ? "Due" : v.status === "paid" ? "Paid" : "Cancelled"}</Tag></div>
      <div className="flex flex-wrap items-start gap-2"><Print />{v.status === "due" && razorpayReady() && <ActionForm action={payInvoice.bind(null, v.id)} button={`Pay ${rupees(v.total)}`} main />}</div></div>
    {v.pay_url && v.status === "due" && <Refresh every={6} />}
    <article className="sheet p-6 sm:p-10 print:border-0 print:shadow-none"><header className="flex flex-wrap justify-between gap-6"><div><p className="display text-[28px] leading-none">{v.seller.gstin ? "Tax invoice" : "Invoice"}</p><p className="mt-2 font-semibold">{v.number}</p></div><dl className="grid grid-cols-[auto_auto] gap-x-5"><dt className="text-mute">Date</dt><dd>{v.issued_on}</dd><dt className="text-mute">Due</dt><dd>{v.due_on}</dd></dl></header>
      <div className="mt-8 grid gap-6 sm:grid-cols-2"><Who title="From" p={v.seller} /><Who title="To" p={v.buyer} /></div>
      <div className="mt-8 overflow-x-auto"><table className="table"><thead><tr><th>Description</th><th className="text-right">Quantity</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead><tbody>{v.items.map((i) => <tr key={i.text}><td>{i.text}</td><td className="text-right tabular-nums">{i.qty}</td><td className="text-right tabular-nums">{rupees(i.rate)}</td><td className="text-right tabular-nums">{rupees(i.amount)}</td></tr>)}{row("Subtotal", v.subtotal)}{v.taxes.map((t) => row(t.label, t.amount))}{row("Total", v.total, true)}</tbody></table></div>
      {v.status === "paid" && <p className="mt-6 font-semibold text-good">Paid {v.paid_at && stamp(v.paid_at)}{v.reference && `. Reference: ${v.reference}`}</p>}{v.status === "void" && <p className="mt-6 font-semibold text-bad">This invoice was cancelled. Nothing is owed.</p>}</article>
    {w.owner && v.status !== "void" && emailReady() && <section className="sheet mt-3 flex flex-wrap items-center justify-between gap-4 p-6 print:hidden"><div><h2>Email</h2><p className="mt-1 text-mute">{!to ? "Add a billing email in this customer's billing details first." : sent ? `${sent.status === "sent" ? "Last emailed" : sent.status === "failed" ? "Last try failed" : "Waiting to go"} to ${sent.to_addr}, ${stamp(sent.sent_at ?? sent.created_at)}.` : `Not emailed yet. It goes to ${to}.`}</p></div>{to && <ActionForm action={emailInvoice.bind(null, v.id)} button={v.status === "paid" ? "Email receipt" : v.due_on < today() ? "Email a reminder" : "Email invoice"} ask={`Email this to ${to}?`} />}</section>}
    {w.owner && v.status === "due" && <section className="sheet mt-3 grid gap-6 p-6 md:grid-cols-2 print:hidden"><div><h2 className="mb-3">Paid another way?</h2><ActionForm action={settleInvoice.bind(null, v.id, "paid")} button="Mark as paid" className="grid gap-3"><Field name="reference" label="Payment reference" placeholder="Bank transfer or UPI number" /></ActionForm></div><div><h2>Sent by mistake?</h2><p className="mt-1 mb-3 text-mute">A cancelled invoice keeps its number and can&apos;t be paid.</p><ActionForm action={settleInvoice.bind(null, v.id, "void")} button="Cancel invoice" ask="Cancel this invoice? This can't be undone." /></div></section>}</>;
}
