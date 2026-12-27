import assert from "node:assert/strict";
import { test } from "node:test";
import { brandVars, contrast } from "../src/lib/brand";
test("any customer colour stays readable", () => {
  for (const color of ["#ffffff", "#000000", "#ffff00", "#0e8f7e", "#c98a5b", "#3f5be6", "#ff0000", "#777777", "#00ff88"]) for (const theme of ["light", "dark"] as const) {
    const v = brandVars({ color, theme, corners: "soft" });
    assert.ok(contrast(v["--brand"], v["--on-brand"]) >= 4.4, `button ${color} ${theme}`);
    assert.ok(contrast(v["--brand-ink"], v["--card"]) >= 4.5, `link ${color} ${theme}`);
    assert.ok(contrast(v["--brand-ink"], v["--brand-soft"]) >= 4.5, `chip ${color} ${theme}`);
    assert.ok(contrast(v["--mute"], v["--sunken"]) >= 4.5 && contrast(v["--mute"], v["--shell"]) >= 4.5, `muted ${color} ${theme}`);
    for (const s of ["--stage-a", "--stage-b"]) assert.ok(contrast("#d9d5df", v[s]) >= 4.5, `stage ${color}`);
  }
});
