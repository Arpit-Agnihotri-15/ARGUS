const { test } = require("node:test");
const assert = require("node:assert/strict");
const { workerHarness } = require("./worker-harness");
const { buildEvidenceChallenge } = require("../lib/evidenceChallenge");

test("Resolver failure, absent records and successful TXT answers remain distinct", async () => {
  let answer;
  const { context } = workerHarness({}, async () => ({ ok: true, json: async () => answer }));
  for (answer of [{ Status: 2 }, { Status: 5 }, {}, { Status: 0, TC: true },
    { Status: 0, Answer: "invalid" }, { Status: 0, Answer: [{ type: 5, data: "alias." }] }]) {
    assert.equal(await context.checkSpfRecord("example.test"), null);
    assert.equal((await context.checkDmarcRecord("example.test")).published, null);
  }
  for (answer of [{ Status: 0 }, { Status: 3 }, { Status: 0, Answer: [{ type: 16, data: '"other"' }] }]) {
    assert.equal(await context.checkSpfRecord("example.test"), false);
    assert.equal((await context.checkDmarcRecord("example.test")).published, false);
  }
  answer = { Status: 0, Answer: [{ type: 16, data: '"V=SPF1 -all"' }, { type: 16, data: '"v=DMARC1; sp=none; p=reject"' }] };
  assert.equal(await context.checkSpfRecord("example.test"), true);
  assert.equal((await context.checkDmarcRecord("example.test")).policy, "reject");
});

test("A numeric link age of zero is cached normally, missing age is retried", () => {
  const { context } = workerHarness();
  for (const value of [0, 550]) {
    assert.equal(context.cachedLookupExpired({ ts: 0, value }, 60000), false);
    assert.equal(context.cachedLookupExpired({ ts: 0, value }, 21600000), true);
  }
  assert.equal(context.cachedLookupExpired({ ts: 0, value: null }, 60000), true);
});

test("Domain gaps, skipped lookups and abstentions cannot become observations", () => {
  const state = (result, id) => buildEvidenceChallenge({ scanResult: result })
    .evidenceLedger.find(node => node.id === id)?.state;
  const result = { score: 75, stats: {}, aiClassification: { available: false } };
  assert.equal(state(result, "domain_posture"), "UNAVAILABLE");
  assert.equal(state(result, "language_model"), "UNAVAILABLE");
  result.stats = { spfStatus: "fail", dmarcStatus: "none", senderDomainAgeDays: 0 };
  assert.equal(state(result, "domain_posture"), "OBSERVED");
  assert.equal(state({ ...result, isKnownContact: true }, "domain_posture"), "UNAVAILABLE");
  result.aiClassification = { available: true, probability: 0 };
  assert.equal(state(result, "language_model"), "INFERRED");
  assert.equal(result.score, 75);
  assert.equal(state({}, "trust_score"), "UNAVAILABLE");
});

test("Worker reports only performed checks and keeps OTP and trusted skips distinct", async () => {
  const { context, send } = workerHarness();
  const payload = { platform: "Gmail", contentText: "", links: [], attachments: [], isLikelyOtp: true };
  const base = { score: 80, outcome: "WARNING_BANNER", stats: { spfStatus: "published", dmarcStatus: "none" },
    aiClassification: { available: false, extractionIncomplete: true }, messageAuthentication: null };
  context.scoreSender = async () => structuredClone(base);
  const read = async () => (await send("internal", { type: "SCORE_SENDER", payload })).result;
  let scan = await read();
  assert(!scan.scanCoverage.completed.includes("Message content"));
  assert(!scan.scanCoverage.completed.includes("Links"));
  assert(scan.scanCoverage.skipped.includes("Sender-domain age (OTP)"));
  assert(!scan.scanCoverage.retryDomainChecks);
  assert(scan.scanCoverage.unavailable.includes("Language estimate"));
  assert.equal(scan.score, 80);
  base.isKnownContact = true;
  scan = await read();
  assert(scan.scanCoverage.skipped.some(s => s.includes("trusted sender")));
  assert.equal(scan.evidenceChallenge.evidenceLedger.find(n => n.id === "domain_posture").state, "UNAVAILABLE");
});

test("JSON passport and PDF agree on extraction gaps, skipped checks and zero probability", () => {
  const { context } = workerHarness();
  const source = require("node:fs").readFileSync(require.resolve("../popup/popup.js"), "utf8");
  require("node:vm").runInContext('const ENGINE_VERSION = "fixture"; const currentSubject = ""; ' +
    source.slice(source.indexOf("function buildScanReport"), source.indexOf("function downloadLocalReport")), context);
  const result = { aiClassification: { available: false, extractionIncomplete: true },
    scanCoverage: { completed: [], unavailable: ["Language estimate"], skipped: ["Sender-domain age (OTP)"] } };
  const report = context.buildScanReport(result);
  assert.equal(report.evidencePassport.inferences.languageClassification, null);
  const lines = require("../lib/pdfReport").aegisReportLines(report).map(line => line.text).join(" ");
  assert.match(lines, /Language estimate/);
  assert.match(lines, /Sender-domain age/);
  assert.match(lines, /Message extraction was incomplete/);
  result.aiClassification = { available: true, probability: 0, probabilityPercent: 0 };
  assert.equal(context.buildScanReport(result).evidencePassport.inferences.languageClassification.probability, 0);
});
