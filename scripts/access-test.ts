// Attacks a production build over HTTP as different users. Run "npm run build" first, then "npm run test:access".
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { fakeSmtp } from "../tests/fake-smtp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beevoice-access-")), PORT = 3219, U = `http://127.0.0.1:${PORT}`;
process.env.BEEVOICE_DB = path.join(dir, "t.db");
delete process.env.OPENAI_API_KEY; delete process.env.WHATSAPP_TOKEN;

async function main() {
  const { all, sqliteHandle, getAgent, one, run } = await import("../src/lib/db"); const a = await import("../src/lib/accounts");
  const pw = crypto.randomBytes(12).toString("base64url");
  const owner = (await a.getUser(await a.createFirstOwner("Owner", "owner@x.test", pw)))!;
  const person = async (role: string, brandId: number | null) => {
    const id = (await a.addUser(owner, { name: role, email: `${role}${brandId}@x.test`, role, brandId })).id;
    return { id, cookie: "beevoice_session=" + (await a.openSession(id)) };
  };
  const clinic = (await getAgent(1))!.brand_id, homes = (await getAgent(2))!.brand_id;
  const who = { owner: "beevoice_session=" + (await a.openSession(owner.id)), manager: await person("manager", clinic), staff: await person("staff", clinic), rival: await person("manager", homes) };
  const smtp = fakeSmtp(), smtpPort = await smtp.listen();
  const env = { ...process.env, NODE_ENV: "production" as const, PORT: String(PORT), GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "g", RAZORPAY_WEBHOOK_SECRET: "r", EXOTEL_STREAM_KEY: "e", TWILIO_AUTH_TOKEN: "tw", SARVAM_API_KEY: "", PUBLIC_URL: "https://bv.test", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_USER: "u", SMTP_PASSWORD: "right", EMAIL_FROM: "hello@bv.test" };
  // A call with a recording, and an invoice, for each of two customers.
  const rec = await import("../src/lib/recordings"), bill = await import("../src/lib/billing");
  await run("INSERT INTO plans (name, price, minutes, extra, agents) VALUES ('Test', 100000, 100, 100, 9)");
  const ownRec = (await one<{ id: number }>("SELECT id FROM calls WHERE agent_id = 1 ORDER BY id DESC"))!.id;
  const foreignRec = (await one<{ id: number }>("SELECT id FROM calls WHERE agent_id = 2 ORDER BY id DESC"))!.id;
  await rec.storeRecording(ownRec, "wav", Buffer.from("RIFFsecret-sound"));
  await rec.storeRecording(foreignRec, "wav", Buffer.from("RIFFsecret-sound"));
  for (const b of [clinic, homes]) await bill.choosePlan(b, 1, false);
  const ownBill = (await bill.listInvoices(clinic))[0].id, foreignBill = (await bill.listInvoices(homes))[0].id;
  const srv = spawn(process.execPath, ["--import", "tsx", "server.ts", "start"], { env, stdio: "ignore" });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(U + "/login"); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    const get = (p: string, cookie = "") => fetch(U + p, { headers: { cookie }, redirect: "manual" });
    let checks = 0; const ok = (v: unknown, m: string) => { assert.ok(v, m); checks++; };

    const pages = ["/", "/talk", "/agents", "/agents/1", "/calls", "/leads", "/appointments", "/messages", "/branding", "/branding/2", "/team", "/account", "/settings", "/connections", "/billing"];
    for (const p of pages) { const r = await get(p); ok(r.status === 307 && r.headers.get("location") === "/login", `signed out ${p}: ${r.status}`); }
    for (const p of ["/api/leads"]) ok((await get(p)).status === 401, "signed out " + p);
    ok((await get("/api/logo/2")).status === 404, "signed out logo");
    const post = (p: string, body: object, cookie = "") => fetch(U + p, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    ok((await post("/api/call", { agentId: 1 })).status === 401, "signed out call");
    ok((await get("/setup")).headers.get("location") === "/login", "setup is closed once an owner exists");

    const code = (await one<{ c: string }>("SELECT login_code c FROM brands WHERE id = ?", clinic))!.c;
    ok(/^[0-9a-f]{12}$/.test(code) && (await (await get(`/login?for=${code}`)).text()).includes("Aarogya"), "branded sign-in page");
    ok(!(await (await get(`/login?for=${clinic}`)).text()).includes("Aarogya"), "customer numbers do not reveal customers");
    const own = (await one<{ id: number }>("SELECT id FROM calls WHERE agent_id = 1"))!.id, foreign = (await one<{ id: number }>("SELECT id FROM calls WHERE agent_id = 2"))!.id;
    const expect = async (c: string, p: string, s: number, m: string) => { const r = await get(p, c); ok(r.status === s, `${m} ${p}: got ${r.status}, wanted ${s}`); };
    for (const p of pages) await expect(who.owner, p, 200, "owner");
    for (const p of ["/", "/talk", "/agents", "/agents/1", `/calls/${own}`, `/branding/${clinic}`, "/team", "/api/leads", "/connections", "/billing", `/billing/${ownBill}`, `/api/calls/${ownRec}/recording`]) await expect(who.manager.cookie, p, 200, "manager");
    for (const p of ["/agents/2", `/calls/${foreign}`, `/branding/${homes}`, "/branding/1", "/settings", `/billing/${foreignBill}`, `/api/calls/${foreignRec}/recording`, `/api/google/connect?brand=${homes}`]) await expect(who.manager.cookie, p, 404, "manager");
    for (const p of ["/", "/talk", "/calls", `/calls/${own}`, "/leads", "/appointments", "/messages", "/account", `/api/calls/${ownRec}/recording`]) await expect(who.staff.cookie, p, 200, "staff");
    for (const p of ["/agents", "/agents/1", "/branding", `/branding/${clinic}`, "/team", "/settings", `/calls/${foreign}`, "/connections", "/billing", `/billing/${ownBill}`, `/api/calls/${foreignRec}/recording`, `/api/google/connect?brand=${clinic}`]) await expect(who.staff.cookie, p, 404, "staff");
    await expect(who.staff.cookie, "/api/leads", 403, "staff");
    // Another customer's name must not appear anywhere, even when the cookie asks for that customer.
    for (const [n, c] of [["manager", who.manager.cookie], ["staff", who.staff.cookie]]) for (const p of ["/", "/talk", "/calls", "/leads", "/appointments", "/messages", ...(n === "manager" ? ["/agents", "/team", "/api/leads", "/connections", "/billing"] : [])]) for (const w of [1, homes]) {
      const t = await (await get(p, `${c}; workspace=${w}`)).text(); ok(!/Northline|Kabir|Vidya|Naina/.test(t), `${n} sees another customer on ${p}`);
    }
    ok((await post("/api/call", { agentId: 2 }, who.manager.cookie)).status === 404, "manager calls a foreign receptionist");
    const live = await (await post("/api/call", { agentId: 1 }, who.staff.cookie)).json();
    ok((await post(`/api/call/${live.callId}`, { text: "hello" }, who.rival.cookie)).status === 404, "rival joins a call"); ok((await post(`/api/call/${live.callId}`, { text: "hello" }, who.staff.cookie)).status === 200, "staff continues own call");

    ok((await get(`/api/calls/${live.callId}/recording`)).status === 404, "signed out recording");
    ok((await post(`/api/calls/${live.callId}/live`, {})).status === 401 && (await post(`/api/calls/${live.callId}/live`, {}, who.rival.cookie)).status === 404 && (await post(`/api/calls/${live.callId}/live`, {}, who.staff.cookie)).status === 200, "live call news");
    ok((await get(`/api/call/${live.callId}`, who.rival.cookie)).status === 404, "rival listens in");
    const put = (cookie: string, id = live.callId) => fetch(`${U}/api/calls/${id}/recording`, { method: "PUT", headers: { cookie }, body: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100)]) });
    ok((await put(who.staff.cookie)).status === 404, "no upload when recording is off"); ok((await put(who.rival.cookie, ownRec)).status === 404, "rival uploads a recording");
    const part = await fetch(`${U}/api/calls/${ownRec}/recording`, { headers: { cookie: who.staff.cookie, range: "bytes=4-9" } }); ok(part.status === 206 && (await part.text()) === "secret", "part of a recording");
    const g = await get(`/api/google/connect?brand=${clinic}`, who.manager.cookie); ok(g.status === 302 && g.headers.get("location")!.startsWith("https://accounts.google.com/"), "manager connects a calendar");
    const gc = g.headers.get("set-cookie")!.split(";")[0], st = new URL(g.headers.get("location")!).searchParams.get("state");
    ok((await get("/api/google/callback?code=x&state=wrong", `${who.manager.cookie}; ${gc}`)).status === 403 && (await get(`/api/google/callback?code=x&state=${st}`, `${who.rival.cookie}; ${gc}`)).status === 403 && (await get(`/api/google/callback?code=x&state=${st}`, who.manager.cookie)).status === 403, "forged calendar connection");
    ok((await post("/api/razorpay/webhook", { event: "payment_link.paid" })).status === 403, "unsigned payment notice"); ok((await get("/api/exotel/next?key=wrong&CallSid=1")).status === 403 && (await get("/api/exotel/next?CallSid=1")).status === 403, "Exotel key");
    for (const p of ["voice", "turn", "after", "status", "recording"]) ok((await fetch(`${U}/api/twilio/${p}`, { method: "POST", body: new URLSearchParams({ CallSid: "x" }) })).status === 403, "unsigned Twilio " + p);

    // Server actions, called directly with ids the screens would never offer.
    const manifest = JSON.parse(fs.readFileSync(".next/server/server-reference-manifest.json", "utf8")).node as Record<string, { exportedName: string }>;
    const ids = Object.fromEntries(Object.entries(manifest).map(([id, v]) => [v.exportedName, id]));
    const act = (name: string, args: unknown[], cookie: string, fields: Record<string, string> = { name: "Hacked", plan: "1", price: "1", minutes: "1", agents: "1", address: "x", reference: "x", token: "x", url: "https://example.com" }) => { assert.ok(ids[name], `no action ${name}`);
      if (args.at(-1) === "$K1") { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(`_1_${k}`, v); f.set("0", JSON.stringify(args)); return fetch(U + "/account", { method: "POST", redirect: "manual", headers: { cookie, origin: U, "next-action": ids[name], accept: "text/x-component" }, body: f }); }
      return fetch(U + "/account", { method: "POST", redirect: "manual", headers: { cookie, origin: U, "next-action": ids[name], "content-type": "text/plain;charset=UTF-8", accept: "text/x-component" }, body: JSON.stringify(args) }); };
    const snap = async () => JSON.stringify([
      ...(await Promise.all(["agents", "knowledge", "leads", "appointments", "brands", "messages"].map((t) => all(`SELECT * FROM ${t}`)))),
      await all("SELECT id, name, email, role, brand_id, password FROM users"),
      await all("SELECT * FROM login_links"),
      await all("SELECT COUNT(*) FROM calls WHERE sample = 1"),
      ...(await Promise.all(["plans", "subscriptions", "invoices", "links", "settings", "emails"].map((t) => all(`SELECT * FROM ${t}`)))),
      await all("SELECT id, status, taken_by, recording FROM calls"),
      await all("SELECT COUNT(*) FROM turns"),
    ]);
    const appt = (await one<{ id: number }>("SELECT id FROM appointments WHERE agent_id = 1 AND status = 'booked'"))!.id, lead = (await one<{ id: number }>("SELECT id FROM leads WHERE agent_id = 1"))!.id, know = (await one<{ id: number }>("SELECT id FROM knowledge WHERE agent_id = 1"))!.id;
    const cfg = { ...(await getAgent(1))!.draft, agentName: "Hacked", phoneNumber: "+15550001111" };
    const attacks: [string, unknown[], string[]][] = [
      ["setLeadStatus", [lead, "lost"], ["", who.rival.cookie]], ["cancelAppointment", [appt], ["", who.rival.cookie]],
      ["deleteKnowledge", [know], ["", who.rival.cookie, who.staff.cookie]], ["saveAgent", [1, cfg, true], ["", who.rival.cookie, who.staff.cookie]], ["restoreVersion", [1, 1], ["", who.rival.cookie, who.staff.cookie]],
      ["clearSamples", [], ["", who.manager.cookie, who.staff.cookie]], ["deleteBrand", [homes], ["", who.manager.cookie, who.staff.cookie]],
      ["personLink", [owner.id], ["", who.manager.cookie, who.staff.cookie]], ["personLink", [who.manager.id], [who.rival.cookie, who.staff.cookie]],
      ["removePerson", [owner.id], ["", who.manager.cookie]], ["removePerson", [who.manager.id], [who.rival.cookie, who.staff.cookie]],
    ];
    const all4 = ["", who.rival.cookie, who.manager.cookie, who.staff.cookie], notManager = ["", who.rival.cookie, who.staff.cookie], form = "$K1";
    attacks.push(...(["take", "back", "say", "phone"].map((k) => ["liveAction", [live.callId, k, "hi"], ["", who.rival.cookie]]) as typeof attacks),
      ["deleteRecording", [ownRec], notManager], ["disconnect", [clinic, "hubspot"], notManager], ["retrySync", [clinic, "hubspot"], notManager], ["archivePlan", [1], all4], ["setAutoInvoices", [true], all4], ["resendEmail", [1], all4], ["endPlan", [clinic, true], all4], ["payInvoice", [ownBill, null], notManager]);
    for (const [n, args, cs] of [["savePlan", [1, null], all4], ["setPlan", [clinic, null], all4], ["emailInvoice", [ownBill, null], all4], ["sendTestEmail", [null], all4], ["saveSeller", [null], all4], ["settleInvoice", [ownBill, "paid", null], all4], ["saveBuyer", [clinic, null], notManager], ["saveCalendars", [clinic, null], notManager], ["saveHubspot", [clinic, null], notManager], ["saveWebhook", [clinic, null], notManager]] as [string, unknown[], string[]][]) attacks.push([n, [...args, form], cs]);
    await run("INSERT INTO links (brand_id, kind, data) VALUES (?, 'hubspot', 'x')", clinic);
    const before = await snap();
    for (const [n, args, cs] of attacks) for (const c of cs) { await act(n, args, c); ok((await snap()) === before, `${n} changed data for someone without access`); }
    const w = await act("openWorkspace", [homes], who.manager.cookie); ok(!(w.headers.get("set-cookie") ?? "").includes("workspace="), "manager switches customer");

    // The same calls must work for the right person, or the checks above would prove nothing.
    await act("setLeadStatus", [lead, "lost"], who.staff.cookie); ok((await one<{ status: string }>("SELECT status FROM leads WHERE id = ?", lead))!.status === "lost", "staff updates own lead");
    await act("saveAgent", [1, { ...cfg, agentName: "Asha Two" }, false], who.manager.cookie); ok((await getAgent(1))!.draft.agentName === "Asha Two" && (await getAgent(1))!.draft.phoneNumber === "", "manager edits, but cannot change the phone number");
    await act("savePlan", [0, null, "$K1"], who.owner, { name: "Gold", price: "4,999.50", minutes: "500", extra: "3", agents: "2" }); ok((await one<{ price: number }>("SELECT price FROM plans WHERE name = 'Gold'"))?.price === 499950, "owner adds a plan");
    await act("saveBuyer", [clinic, null, "$K1"], who.manager.cookie, { name: "Clinic Pvt Ltd" }); ok((await bill.buyer(clinic)).name === "Clinic Pvt Ltd", "manager saves billing details");
    await act("settleInvoice", [ownBill, "paid", null, "$K1"], who.owner, { reference: "UTR9" }); ok((await bill.getInvoice(ownBill))!.status === "paid", "owner marks an invoice paid");
    await act("liveAction", [live.callId, "take"], who.staff.cookie); await act("liveAction", [live.callId, "say", "This is Sam"], who.staff.cookie); const news = await (await get(`/api/call/${live.callId}`, who.staff.cookie)).json(); ok(news.taken && news.staff[0].text === "This is Sam", "staff take over a call and speak");
    await act("deleteRecording", [ownRec], who.manager.cookie); ok((await get(`/api/calls/${ownRec}/recording`, who.manager.cookie)).status === 404, "manager deletes a recording");
    const over = await new Promise<number>((r) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/voice/exotel`); w.on("unexpected-response", (_, x) => r(x.statusCode!)); w.on("open", () => r(200)); w.on("error", () => {}); }); ok(over === 403, "phone line without a key");
    // Email, through the real app and a pretend mail server.
    const mailed = async (n: number) => { for (let i = 0; i < 100 && smtp.mails.length < n; i++) await new Promise((r) => setTimeout(r, 50)); return smtp.mails.length; };
    await new Promise((r) => setTimeout(r, 300)); ok(smtp.mails.length === 0, "refused requests sent no email"); const forgot = async (email: string) => (await act("forgotPassword", [null, "$K1"], "", { email })).text();
    const [a1, a2] = [await forgot("nobody@x.test"), await forgot(`manager${clinic}@x.test`)]; const msg = (t: string) => t.match(/"message":"[^"]+"/)?.[0]; ok(msg(a1) && msg(a1) === msg(a2), "the answer doesn't reveal who has an account");
    ok(await mailed(1) === 1 && smtp.mails[0].to === `manager${clinic}@x.test`, "reset email sent to the account only"); const link = smtp.mails[0].text.match(/https:\/\/bv\.test(\/welcome\/[\w-]+)/)![1]; ok((await (await get(link)).text()).includes("Choose a password for"), "the emailed link opens");
    const inv = await (await act("addPerson", [null, "$K1"], who.manager.cookie, { name: "New", email: "new@x.test", role: "staff" })).text(); ok(inv.includes('"emailed":"new@x.test"') && await mailed(2) === 2 && smtp.mails[1].text.includes("invited to Aarogya"), "invite emailed"); ok((await get("/forgot")).status === 200, "forgot page");
    await run("UPDATE brands SET billing = ? WHERE id = ?", JSON.stringify({ email: "pay@cust.test" }), clinic); await act("emailInvoice", [ownBill, null], who.owner); ok(await mailed(3) === 3 && smtp.mails[2].to === "pay@cust.test", "owner emails an invoice");
    // A genuine phone call through the same server that serves the pages.
    const phone = (await (await import("../src/lib/calls")).startCall({ agentId: 1, channel: "phone", externalId: "CA1", provider: "twilio", lang: "en" })).callId;
    const said = await new Promise<string>((r) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/voice/twilio`, { headers: { "x-twilio-signature": crypto.createHmac("sha1", "tw").update("wss://bv.test/voice/twilio").digest("base64") } });
      w.on("open", () => setTimeout(() => { w.send(JSON.stringify({ type: "setup", callSid: "CA1" })); w.send(JSON.stringify({ type: "prompt", voicePrompt: "What are the consultation fees?", lang: "en-IN", last: true })); }, 800)); w.on("message", (d) => { r(String(d)); w.close(); }); w.on("error", (e) => r(e.message)); w.on("close", () => r("closed")); });
    ok(JSON.parse(said).type === "text" && (await one<{ n: number }>("SELECT COUNT(*) n FROM turns WHERE call_id = ?", phone))!.n >= 3, "a signed phone call is answered");
    await act("removePerson", [who.staff.id], who.manager.cookie); ok(!(await a.getUser(who.staff.id)) && (await get("/calls", who.staff.cookie)).status === 307, "a removed person is out immediately");
    await act("signOut", [], who.manager.cookie); ok((await get("/", who.manager.cookie)).status === 307, "sign out ends the session on the server");
    const h = await get("/login"); ok(h.headers.get("referrer-policy") === "no-referrer", "referrer policy");
    console.log(`${checks} access checks passed`); (await sqliteHandle()).close();
  } finally { smtp.server.close(); srv.kill(); if (process.platform === "win32" && srv.pid) spawnSync("taskkill", ["/PID", String(srv.pid), "/T", "/F"], { stdio: "ignore" }); }
}
main().then(() => 0, (e) => { console.error("FAILED:", e.message); return 1; }).then((c) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp folder */ } process.exit(c); });
