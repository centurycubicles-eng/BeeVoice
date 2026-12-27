process.env.BEEVOICE_DB = ":memory:"; process.env.BEEVOICE_NO_SAMPLES = "1"; process.env.PUBLIC_URL = "https://bv.test"; for (const k of ["RAZORPAY_KEY_ID", "SMTP_HOST"]) delete process.env[k];
import assert from "node:assert/strict"; import { after, before, test } from "node:test";
import * as acc from "../src/lib/accounts"; import * as bill from "../src/lib/billing"; import { all, one, run } from "../src/lib/db"; import * as mail from "../src/lib/email"; import { setNowForTests } from "../src/lib/time"; import { fakeSmtp } from "./fake-smtp";
const T0 = new Date("2026-12-25T04:40:00Z"); setNowForTests(T0); let code: string | null = null;
const smtp = fakeSmtp(() => code), last = () => smtp.mails.at(-1)!, row = async () => (await one<{ status: string; body: string; error: string; id: number }>("SELECT * FROM emails ORDER BY id DESC LIMIT 1"))!, token = (t: string) => t.match(/\/welcome\/([\w-]+)/)![1];
let owner: acc.User; let brand: { id: number; name: string };
before(async () => {
  assert.equal(mail.emailReady(), false);
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(await smtp.listen()), SMTP_USER: "u", SMTP_PASSWORD: "right", EMAIL_FROM: "hello@bv.test" });
  assert.equal(mail.emailReady(), true);
  brand = (await one<{ id: number; name: string }>("SELECT * FROM brands WHERE main = 0 ORDER BY id LIMIT 1"))!;
});
after(() => { smtp.server.close(); });

test("an invite arrives in the customer's name, works once, and leaves no link behind", async () => {
  owner = (await acc.getUser(await acc.createFirstOwner("Olu", "o@x.test", "correct horse 42")))!;
  const p = await acc.addUser(owner, { name: "Mia <b>", email: "mia@x.test", role: "manager", brandId: brand.id }), id = await mail.linkEmail("invite", (await acc.getUser(p.id))!, p.token, "7 days");
  assert.ok(!(await row()).body.includes(p.token) && !JSON.stringify(await all("SELECT * FROM emails")).includes(p.token), "sealed while waiting");
  assert.equal(await mail.sendEmail(id), ""); assert.equal(await mail.sendEmail(id), ""); assert.equal(smtp.mails.length, 1, "sent once"); assert.equal(last().to, "mia@x.test"); assert.match(last().head, new RegExp(`From: "?${brand.name}"? <hello@bv.test>`)); assert.ok(!last().html.includes("<b>") && last().html.includes(`https://bv.test/welcome/${p.token}`));
  assert.equal((await row()).body, ""); assert.equal(await acc.useLink(token(last().text), "another phrase 77"), p.id);
});
test("forgotten passwords: only real accounts, limited, and only the newest link works", async () => {
  assert.equal(await acc.selfLink("nobody@x.test", mail.mayRequestReset), null); const seen: string[] = [];
  for (let i = 0; i < 5; i++) { const r = await acc.selfLink(" MIA@x.test", mail.mayRequestReset); if (r) { await mail.sendEmail(await mail.linkEmail("reset", r.user, r.token, "1 hour")); seen.push(token(last().text)); } }
  assert.equal(seen.length, 3); assert.equal(await acc.readLink(seen[0]), undefined); assert.ok(await acc.readLink(seen[2])); setNowForTests(new Date(+T0 + 61 * 6e4)); assert.equal(await acc.readLink(seen[2]), undefined); assert.ok(await acc.selfLink("mia@x.test", mail.mayRequestReset)); setNowForTests(T0);
  assert.ok(await acc.checkPassword("mia@x.test", "another phrase 77"), "the old password still works until the link is used");
});
test("temporary faults are retried, refusals are not, and stale links are never sent", async () => {
  const u = (await acc.getUser(owner.id))!; code = "451 busy"; assert.match(await mail.sendEmail(await mail.testEmail(u)), /refused/); assert.equal((await row()).status, "waiting"); code = null; const n = smtp.mails.length; await mail.runEmails(); assert.equal(smtp.mails.length, n, "waits first");
  setNowForTests(new Date(+T0 + 2 * 6e4)); await Promise.all([mail.runEmails(), mail.runEmails()]); assert.equal(smtp.mails.length, n + 1); assert.equal((await row()).status, "sent");
  code = "550 no such user"; assert.match(await mail.sendEmail(await mail.testEmail(u)), /address was refused/); assert.equal((await row()).status, "failed"); code = null; await mail.retryEmail((await row()).id); assert.equal((await row()).status, "sent");
  process.env.SMTP_PASSWORD = "wrong"; assert.match(await mail.sendEmail(await mail.testEmail(u)), /user name or password/); process.env.SMTP_PASSWORD = "right";
  await mail.linkEmail("reset", u, "stale-token", "1 hour"); setNowForTests(new Date(+T0 + 3 * 36e5)); const m = smtp.mails.length; await mail.runEmails(); assert.equal(smtp.mails.length, m); assert.equal((await row()).status, "failed"); assert.equal((await row()).body, ""); setNowForTests(T0);
  const port = process.env.SMTP_PORT; process.env.SMTP_PORT = "1"; assert.match(await mail.sendEmail(await mail.testEmail(u)), /couldn't be reached/); process.env.SMTP_PORT = port; await run("DELETE FROM emails");
});
test("invoices: nothing automatic until turned on, then invoice and one receipt", async () => {
  await run("INSERT INTO plans (name, price, minutes, extra, agents) VALUES ('Test', 499900, 10, 250, 1)"); await run("INSERT INTO settings VALUES ('seller', ?)", JSON.stringify({ name: "Seller, Ltd", address: "1 Road", state: "Haryana", gstin: "06ABCDE1234F1Z5", email: "accounts@seller.test" }));
  await bill.choosePlan(brand.id, 1, false); const v = (await bill.listInvoices(brand.id))[0]; assert.equal((await all("SELECT * FROM emails")).length, 0); await assert.rejects(mail.invoiceEmail(v, "invoice"), /billing email/);
  await run("UPDATE brands SET billing = ? WHERE id = ?", JSON.stringify({ email: "pay@cust.test" }), brand.id); assert.equal(await mail.sendEmail(await mail.invoiceEmail(v, "invoice")), "");
  assert.equal(last().to, "pay@cust.test"); assert.match(last().head, /Reply-To: accounts@seller\.test/); assert.ok(last().head.includes("Seller, Ltd")); for (const x of ["₹5,898.82", "CGST 9%", "06ABCDE1234F1Z5", v.number]) assert.ok(last().html.includes(x) && last().text.includes(x), x); assert.ok(last().text.includes("See the invoice:"), "no promise to pay online without Razorpay");
  await run("INSERT INTO settings VALUES ('email_invoices', '1')"); setNowForTests(new Date("2027-01-26T05:00:00Z")); await bill.billFinishedMonths(); assert.equal((await row()).status, "waiting"); await mail.runEmails(); assert.match(last().head, /Subject: Invoice BV\/26-27\/0002/);
  await mail.invoiceEmail((await bill.listInvoices(brand.id))[1], "reminder"); const n = smtp.mails.length; assert.equal(await bill.markPaid(v.id, "UTR7"), true); assert.equal(await bill.markPaid(v.id, "UTR7"), false); await mail.runEmails(); assert.equal(smtp.mails.length, n + 1, "one receipt, and no reminder for a paid invoice"); assert.match(last().text, /UTR7/); setNowForTests(T0);
});
