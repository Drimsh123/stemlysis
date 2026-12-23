import assert from "node:assert/strict";
import { test } from "node:test";
import { creditCost } from "../../lib/credits.ts";
import { SEPARATION_MODES } from "../../lib/stems.ts";

test("credit cost charges per started minute", () => {
  assert.equal(creditCost(1, "two-stem"), 10);
  assert.equal(creditCost(60, "two-stem"), 10);
  assert.equal(creditCost(61, "two-stem"), 20);
  assert.equal(creditCost(61, "four-stem"), 32);
});

test("credit cost rejects invalid durations", () => {
  assert.throws(() => creditCost(0, "two-stem"));
  assert.throws(() => creditCost(Number.NaN, "four-stem"));
});

test("mode to stems mapping matches the spec", () => {
  const byId = Object.fromEntries(SEPARATION_MODES.map((m) => [m.id, m.stems]));
  assert.deepEqual(byId["two-stem"], ["vocals", "instrumental"]);
  assert.deepEqual(byId["four-stem"], ["vocals", "drums", "bass", "other"]);
});
