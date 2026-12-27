import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import Database from "better-sqlite3";
import { TEMPLATES } from "../src/lib/templates";

test("a database from before branding keeps its data and gains customers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beevoice-")), file = path.join(dir, "old.db");
  const old = new Database(file);
  old.exec("CREATE TABLE agents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, industry TEXT NOT NULL, draft TEXT NOT NULL, published TEXT, version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)");
  const c = JSON.stringify(TEMPLATES.clinic.config);
  old.prepare("INSERT INTO agents VALUES (7,'Asha','clinic',?,?,3,'2026-12-25')").run(c, c); old.close();
  process.env.BEEVOICE_DB = file;
  const { all, sqliteHandle, getAgent } = await import("../src/lib/db");
  assert.equal((await getAgent(7))!.version, 3); assert.equal((await all("SELECT 1 FROM agents")).length, 1);
  assert.deepEqual(await all("SELECT b.name, b.main FROM agents a JOIN brands b ON b.id = a.brand_id"), [{ name: "Aarogya Care Clinic", main: 0 }]);
  assert.deepEqual(await all("SELECT name FROM brands WHERE main = 1"), [{ name: "BeeVoice" }]);
  assert.equal((await all("SELECT 1 FROM brands WHERE login_code IS NULL")).length, 0);
  (await sqliteHandle()).close(); fs.rmSync(dir, { recursive: true });
});
