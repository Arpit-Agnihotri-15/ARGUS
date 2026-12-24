import test from "node:test";
import assert from "node:assert/strict";
import { examples } from "../src/demo.js";
import * as demo from "../src/demo.js";
import { readScans, serialize } from "../src/evidence.ts";
test("demo scores reconcile and respect extension boundaries", () => {
  for (const s of examples)
    assert.equal(
      s.score,
      100 +
        Object.values(s.summary)
          .flat()
          .reduce((v, d) => v + d.delta, 0),
    );
  assert.deepEqual([38, 44, 45, 84, 85].map(demo.outcomeFor), [
    "QUARANTINE",
    "QUARANTINE",
    "WARNING_BANNER",
    "WARNING_BANNER",
    "SAFE_INBOX",
  ]);
});
test("match words without accidental fragments", () => {
  for (const word of ["hi", "ci"])
    assert.equal(demo.hasWord("this is a city picnic.", word), false);
  assert.ok(demo.hasWord("hi, team", "hi"));
});
