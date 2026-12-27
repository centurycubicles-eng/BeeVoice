import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchPage, strip } from "../src/lib/website";
test("private addresses are refused", async () => {
  for (const u of ["http://127.0.0.1:3210/", "http://localhost/", "http://[::1]/", "http://192.168.1.1/", "http://169.254.169.254/", "file:///etc/passwd"]) await assert.rejects(fetchPage(u), /Private|https|valid|find/i);
});
test("html becomes readable text", () => { assert.equal(strip("<style>x{}</style><p>Fees &amp; hours</p><script>1</script><p>9&nbsp;AM</p>"), "Fees & hours\n\n9 AM"); });
