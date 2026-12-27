process.env.BEEVOICE_DB = ":memory:"; process.env.BEEVOICE_NO_SAMPLES = "1"; delete process.env.SETUP_CODE;
import assert from "node:assert/strict";
import { test } from "node:test";
import * as a from "../src/lib/accounts";
import { all, one } from "../src/lib/db";
import { setupAllowed } from "../src/lib/setup";
import { setNowForTests } from "../src/lib/time";
const P = "correct horse 42", Q = "another phrase 77", T0 = new Date("2026-12-25T04:40:00Z");
setNowForTests(T0);
let owner: a.User, manager: a.User;
test("one first owner only, even when two people race", async () => {
  await assert.rejects(a.createFirstOwner("O", "o@x.test", "short"), /10 characters/);
  const r = await Promise.allSettled([a.createFirstOwner("O", "O@X.test ", P), a.createFirstOwner("Thief", "t@x.test", P)]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1); owner = (await a.listUsers(null))[0]; assert.equal((await a.listUsers(null)).length, 1);
});
test("invite link: works once, then sign in", async () => {
  const { id, token } = await a.addUser(owner, { name: "Mia", email: "Mia@x.test", role: "manager", brandId: 2 });
  await assert.rejects(a.checkPassword("mia@x.test", P), /don't match/);
  assert.equal(await a.useLink(token, P), id); await assert.rejects(a.useLink(token, Q), /already used/);
  assert.equal(await a.checkPassword(" MIA@x.test", P), id); manager = (await a.getUser(id))!;
});
test("links expire", async () => {
  const { id, token } = await a.addUser(owner, { name: "Late", email: "late@x.test", role: "staff", brandId: 2 });
  setNowForTests(new Date(+T0 + 8 * 864e5)); assert.equal(await a.readLink(token), undefined); setNowForTests(T0); await a.removeUser(owner, id);
});
test("managers stay inside their own customer and below owners", async () => {
  const other = (await a.addUser(owner, { name: "Kim", email: "kim@x.test", role: "staff", brandId: 3 })).id;
  await assert.rejects(a.addUser(manager, { name: "X", email: "x@x.test", role: "owner", brandId: null }), /can't/);
  const s = (await a.getUser((await a.addUser(manager, { name: "Sam", email: "sam@x.test", role: "staff", brandId: 3 })).id))!; assert.equal(s.brand_id, 2);
  for (const id of [owner.id, other]) { await assert.rejects(a.newLink(manager, id), /can't manage/); await assert.rejects(a.removeUser(manager, id), /can't manage/); }
  await assert.rejects(a.newLink(s, manager.id), /can't manage/); await assert.rejects(a.addUser(s, { name: "Y", email: "y@x.test", role: "staff", brandId: 2 }), /can't/);
  await assert.rejects(a.removeUser(owner, owner.id), /yourself/);
});
test("sessions: stored as a fingerprint, expire, end on removal and password change", async () => {
  const t = await a.openSession(manager.id); assert.equal((await a.sessionUser(t))!.id, manager.id); assert.equal(await one("SELECT 1 FROM sessions WHERE token = ?", t), undefined);
  setNowForTests(new Date(+T0 + 15 * 864e5)); assert.equal(await a.sessionUser(t), undefined); setNowForTests(T0);
  await assert.rejects(a.changePassword(manager.id, "wrong wrong wrong", Q), /current password/); await a.changePassword(manager.id, P, Q);
  assert.equal(await a.sessionUser(t), undefined); await a.checkPassword("mia@x.test", Q);
  const t2 = await a.openSession(manager.id); await a.removeUser(owner, manager.id); assert.equal(await a.sessionUser(t2), undefined);
});
test("guessing is blocked, even in parallel, then clears", async () => {
  const r = await Promise.allSettled(Array.from({ length: 12 }, () => a.checkPassword(owner.email, "guess guess 1")));
  assert.equal(r.filter((x) => x.status === "rejected" && /Too many/.test(x.reason.message)).length, 4);
  const email = owner.email; await assert.rejects(a.checkPassword(email, P), /Too many/);
  setNowForTests(new Date(+T0 + 16 * 6e4)); assert.equal(await a.checkPassword(email, P), owner.id); setNowForTests(T0);
});
test("passwords are never stored in the clear", async () => { assert.ok(!JSON.stringify(await all("SELECT * FROM users")).includes(P)); });
test("only this computer, or the setup code, can create the first owner", () => {
  assert.ok(setupAllowed("localhost:3210", "")); assert.ok(!setupAllowed("evil.example.com", "")); assert.ok(!setupAllowed(null, ""));
  process.env.SETUP_CODE = "s3cret"; assert.ok(!setupAllowed("localhost", "")); assert.ok(setupAllowed("app.example.com", "s3cret")); delete process.env.SETUP_CODE;
});
