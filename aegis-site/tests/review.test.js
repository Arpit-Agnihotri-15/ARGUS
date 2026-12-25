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
import * as evidence from "../src/evidence.ts";
test("reconcile only recorded adjustments and retain skipped checks", () => {
  const s = readScans({
    lastScan: {
      ...sample,
      score: 70,
      summary: { a: [{ label: "risk", delta: -20 }] },
      scanCoverage: { skipped: ["History"] },
    },
  })[0];
  const e = JSON.parse(serialize(s));
  assert.deepEqual(e.skippedChecks, ["History"]);
  assert.equal(e.scoreExplanation.remaining, -10);
  assert.equal(evidence.layerNames.length, 6);
});
test("elapsed spacing reflects time gaps", () =>
  assert.equal(evidence.timePosition(10, 0, 100), 0.1));
test("verification advice reflects requested payment changes", () => {
  const { evidence: e } = readScans({ lastScan: examples[1] })[0];
  assert.match(evidence.recommendation(e), /payment/i);
});
const scan = (id, ts, score, provider = "gmail") =>
  readScans({
    lastScan: {
      ...sample,
      scanId: id,
      ts,
      score,
      mailProvider: provider,
      messageIdentityKey: "m1",
      stats: { spfStatus: "unknown", dkimStatus: "unavailable" },
    },
  });
test("rescans replace messages within provider only", () => {
  const result = evidence.merge(scan("a", 1, 92), scan("b", 2, 20));
  assert.equal(result.length, 1);
  assert.equal(result[0].evidence.score, 20);
  assert.equal(evidence.merge(result, scan("c", 1, 92))[0].evidence.score, 20);
  assert.equal(evidence.merge(result, scan("d", 3, 99, "outlook")).length, 2);
});
test("placeholder policy is missing", () =>
  assert.ok(
    evidence
      .origins(scan("a", 1, 92)[0].evidence)
      .includes("Domain records unavailable"),
  ));
test("export bounded previous verdict references", () => {
  const [s] = evidence.merge(scan("a", 1, 92), scan("b", 2, 20));
  assert.equal(JSON.parse(serialize(s)).previousScans[0].score, 92);
});
test("extended fictional study spans both providers and repeats senders", () => {
  const d = demo.study;
  assert.equal(d.length, 84);
  assert.equal(new Set(d.map((s) => s.mailProvider)).size, 2);
  assert.equal(new Set(d.map((s) => s.sender)).size, 6);
});
test("one-record selection produces a compact single report with history", async () => {
  const s = evidence.merge(scan("prior", 1, 92), scan("latest", 2, 20));
  const pdf = new TextDecoder().decode(await report(s, true));
  assert.ok(pdf.includes("prior"));
  assert.ok(!pdf.includes("1 records"));
  assert.match(pdf, /Page 1 of 1/);
});
test("bound rescan snapshots and minimize retained information", () => {
  let records = [];
  for (let i = 1; i <= 300; i++)
    records = evidence.merge(records, scan("s" + i, i, 65));
  assert.equal(records[0].history.length, 5);
  assert.ok(!("sender" in records[0].history[0]));
  assert.equal(
    evidence.merge(
      [],
      Array.from({ length: 300 }, (_, i) => ({
        ...records[0],
        key: String(i),
      })),
    ).length,
    250,
  );
});
test("stable message identity supports rescans without scan IDs", () => {
  const changed = evidence.merge(scan("", 1, 92), scan("", 2, 20));
  assert.equal(changed[0].history[0].score, 92);
  assert.equal(evidence.merge(changed, scan("", 2, 20))[0].history.length, 1);
});

test("versioned score floor accounts for combined penalties without hiding gaps", () => {
  const e = {
    ...scan("x", 1, 0)[0].evidence,
    engineVersion: "1.43.5",
    findings: [
      { category: "links", delta: -75 },
      { category: "sender", delta: -45 },
      { category: "links", delta: null },
    ],
  };
  assert.equal(evidence.explain(e).floorAdjustment, 20);
  assert.equal(evidence.explain(e).remaining, 0);
  assert.equal(evidence.explain({ ...e, score: 5 }).remaining, 25);
  assert.equal(evidence.explain({ ...e, engineVersion: "" }).remaining, 20);
});

test("flattened extension breakdown fills missing scores once and flags conflicts", () => {
  const read = (summary, breakdown) =>
    readScans({
      lastScan: { sender: "review@example.org", score: 75, summary, breakdown },
    })[0].evidence;
  const risk = { label: "Combined link risk", delta: -25 };
  const partial = read({ links: [{ label: risk.label }] }, [risk]);
  assert.equal(partial.findings[0].category, "links");
  assert.equal(evidence.explain(partial).remaining, 0);
  assert.equal(evidence.explain(read({}, [risk])).remaining, 0);
  assert.equal(read({ links: [risk] }, [risk]).findings.length, 1);
  const conflict = evidence.explain(
    read({ links: [risk] }, [{ ...risk, delta: -30 }]),
  );
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.net, -25);
  assert.equal(evidence.explain(read({}, [])).status, "partial");
});
