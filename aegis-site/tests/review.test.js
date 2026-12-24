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
const sample = {
  scanId: "sample-497",
  mailProvider: "outlook",
  engineVersion: "1.43.5",
  scanDurationMs: 0,
  email: "test@example.org",
  scanCoverage: {
    mode: "partial",
    completed: ["Links"],
    unavailable: ["Sender identity"],
  },
};
test("preserve scan identity and partial coverage without requiring a DNS retry", () => {
  const e = JSON.parse(serialize(readScans({ lastScan: sample })[0]));
  for (const k of [
    "scanId",
    "mailProvider",
    "engineVersion",
    "scanDurationMs",
    "scanCoverage",
  ])
    assert.deepEqual(e[k], sample[k]);
  assert.equal(e.messageId, "");
});
import { report } from "../src/utils/pdfGenerator.js";
test("PDF preserves scan references, coverage and Unicode identifiers", async () => {
  const pdf = new TextDecoder().decode(
    await report(readScans({ lastScan: { ...sample, subject: "pаypal" } })),
  );
  for (const t of [
    "sample-497",
    "1.43.5",
    "outlook",
    "0 ms",
    "Sender identity",
    "U+0430",
  ])
    assert.ok(pdf.includes(t), t);
});
import { readFileSync, statSync } from "node:fs";
test("site icon stays within navigation budget", () => {
  const href = readFileSync("index.html", "utf8").match(
    /href="(\/[^"]+\.png)"/,
  )[1];
  assert.ok(statSync("public" + href).size < 40000);
});
