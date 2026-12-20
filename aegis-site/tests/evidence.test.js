import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { merge, readScans, digest, serialize } from "../src/evidence.ts";
import { report } from "../src/utils/pdfGenerator.js";
const scan = (data) =>
  readScans({
    lastScan: { sender: "student@example.org", subject: "Invoice", ...data },
  })[0];
test("missing evidence remains unknown even at maximum trust", () => {
  const e = scan({ score: 100, outcome: "constructor" }).evidence;
  assert.equal(e.outcome, "UNKNOWN");
  for (const k of ["spf", "dkim", "dmarc", "decision", "timestamp"])
    assert.equal(e[k], "");
});
test("malformed input is bounded", () => {
  assert.deepEqual(readScans(null), []);
  const e = scan({
    score: 101,
    ts: Infinity,
    subject: "x".repeat(600),
    summary: { bad: [null, {}], other: "oops" },
  }).evidence;
  assert.equal(e.score, null);
  assert.equal(e.timestamp, "");
  assert.equal(e.subject.length, 512);
  assert.deepEqual(e.findings, []);
});
test("keeps repeated subjects and deduplicates stable IDs", () => {
  assert.equal(merge([scan({ ts: 1 })], [scan({ ts: 2 })]).length, 2);
  const history = merge(
    [scan({ ts: 2, messageId: "a", score: 0 })],
    [scan({ ts: 1, messageId: "a", score: 80 })],
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].evidence.score, 0);
  assert.equal(
    merge(
      [],
      Array.from({ length: 260 }, (_, i) => scan({ ts: i + 1 })),
    ).length,
    250,
  );
});
test("authentication comes from explicit fields only", () => {
  const e = scan({
    score: 0,
    authentication: { spf: "pass" },
    actionAssurance: { decision: "VERIFY" },
  }).evidence;
  assert.equal(e.spf, "pass");
  assert.equal(e.decision, "VERIFY");
});
test("JSON checksum and PDF match, Unicode survives as an escape", async () => {
  const s = scan({
    subject: "pаypal",
    summary: { risk: [{ label: "Check domain", delta: 0 }] },
  });
  const expected = createHash("sha256").update(serialize(s)).digest("hex");
  assert.equal(await digest(s), expected);
  const pdf = new TextDecoder().decode(await report([s]));
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.ok(pdf.includes(expected));
  assert.ok(pdf.includes("u0430"));
  assert.match(pdf, /UNKNOWN/);
  assert.doesNotMatch(pdf, /SAFE_INBOX|ALLOWED|tamper-proof/i);
});
import { analysis, serializeBatch } from "../src/evidence.ts";
test("membrane references preserve unknown checks and zero trust", () => {
  const s = scan({
    score: 0,
    summary: {
      "M0 history": [{ label: "known" }],
      Lookalike: [{ label: "different" }],
      Attachment: [{ label: "file" }],
    },
  });
  const groups = analysis(s.evidence);
  assert.deepEqual(
    groups.filter((g) => g.indexes.length).map((g) => g.id),
    ["M0", "M2", "Other"],
  );
  const batch = JSON.parse(serializeBatch([s, scan({})]));
  assert.equal(batch.summary.meanTrust, 0);
  assert.equal(batch.summary.scored, 1);
  assert.deepEqual(batch.records[0], JSON.parse(serialize(s)));
});

import { exportName, interpretation } from "../src/evidence.ts";
test("download names separate scope and source without leaking sender or subject", () => {
  const rows = [scan({ outcome: "QUARANTINE" })];
  const name = exportName(rows, false, "pdf");
  assert.match(name, /^AEGIS-Extension-QUARANTINE-.*\.pdf$/);
  assert.notEqual(name, exportName(rows, false, "pdf"));
  assert.doesNotMatch(name, /Invoice|student/);
  assert.match(exportName(rows, true, "json"), /selection-1-.*\.json$/);
});
test("specific advice follows supplied evidence", () => {
  const e = scan({ summary: { Urgency: [{ label: "act now" }] } }).evidence;
  assert.match(interpretation(e, analysis(e)[3]), /deadline/);
  assert.match(interpretation(e, analysis(e)[2]), /No domain/);
});
