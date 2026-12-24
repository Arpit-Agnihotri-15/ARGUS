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

test("provider checks survive normalization independently of domain policy", async () => {
  const s = scan({
    messageAuthentication: {
      available: true,
      provider: "Gmail",
      spf: "pass",
      dkim: "pass",
      dmarc: "pass",
    },
    stats: {
      spfStatus: "published",
      dkimStatus: "unavailable",
      dmarcStatus: "none",
    },
  });
  const e = JSON.parse(serialize(s));
  assert.deepEqual([e.spf, e.dkim, e.dmarc], ["pass", "pass", "pass"]);
  assert.equal(e.domainPolicy.dmarc, "none");
  const pdf = new TextDecoder().decode(await report([s]));
  assert.match(pdf, /Message SPF "pass"/);
  assert.match(pdf, /Domain DNS only/);
});
test("message stats, zero counts and extension categories reach their membranes", () => {
  const s = scan({
    isKnownContact: false,
    stats: {
      messageAuthAvailable: true,
      messageSpfStatus: "pass",
      messageDkimStatus: "fail",
      messageDmarcStatus: "none",
      senderFirstSeenDays: 0,
      senderDomainAgeDays: 2,
      aiProbabilityPercent: 0,
    },
    summary: {
      sender: [
        { label: "Sender domain registered only 2 days ago" },
        { label: "No SPF record published on sending domain" },
      ],
      ai: [{ label: "local estimate" }],
    },
  });
  const e = s.evidence,
    g = analysis(e);
  assert.equal(e.dkim, "fail");
  assert.match(g[0].detail, /0 days/);
  assert.deepEqual(g[1].indexes, [1]);
  assert.deepEqual(g[2].indexes, [0]);
  assert.deepEqual(g[3].indexes, [2]);
  assert.match(g[3].detail, /0%/);
});
test("domain records and unavailable provider data never become message passes", () => {
  for (const data of [
    { stats: { spfStatus: "published", dmarcStatus: "reject" } },
    {
      messageAuthentication: { available: false, spf: "pass" },
      stats: { messageSpfStatus: "pass" },
    },
  ]) {
    assert.equal(scan(data).evidence.spf, "");
  }
});
test("timestamp-free lastScan copy preserves the indexed time", () => {
  const copy = { subjectKey: "invoice", stats: { messageDkimStatus: "pass" } };
  const rows = readScans({
    lastScan: { ...copy, email: "A@example.org" },
    scanResultsByEmail: { "a@example.org": { ...copy, ts: 1 } },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evidence.timestamp, new Date(1).toISOString());
});

test("multi-action scans retain individual decisions and match the summary to its reason", async () => {
  const s = scan({
    actionAssurance: {
      summaryDecision: "BLOCKED",
      actions: [
        { label: "Read", decision: "ALLOWED" },
        {
          label: "Payment",
          decision: "BLOCKED",
          reason: "Changed account",
          evidenceCoveragePercent: 0,
          verificationSteps: ["Call supplier"],
        },
      ],
    },
  });
  assert.equal(s.evidence.action, "Payment");
  assert.equal(s.evidence.reason, "Changed account");
  assert.equal(s.evidence.actions[1].coverage, 0);
  const pdf = new TextDecoder().decode(await report([s]));
  assert.match(pdf, /Call supplier/);
  assert.match(pdf, /"Read" \/ "ALLOWED"/);
});

test("incomplete domain lookups remain visible in normalized and PDF evidence", async () => {
  const s = scan({
    score: 100,
    outcome: "SAFE_INBOX",
    scanCoverage: { retryDomainChecks: true },
  });
  assert.equal(JSON.parse(serialize(s)).retryDomainChecks, true);
  assert.match(
    new TextDecoder().decode(await report([s])),
    /Domain lookups incomplete/,
  );
});
