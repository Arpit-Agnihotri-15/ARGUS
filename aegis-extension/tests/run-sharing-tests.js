const assert = require("node:assert/strict");
const { test } = require("node:test");
const { workerHarness } = require("./worker-harness");

const privateText = "mailbox-marker@example.test";
const dashboard = { url: "https://argus-theta-three.vercel.app/?view=dashboard" };
const scan = {
  ts: Date.now(),
  scanId: "667149c3-7fe1-4691-8574-62c3211bcb3a", mailProvider: "gmail",
  score: 80, outcome: "WARNING_BANNER", email: privateText, subject: privateText,
  summary: { sender: [{ label: privateText, delta: -20 }] },
  links: [{ href: privateText }], attachments: [{ name: privateText }],
  messageAuthentication: { available: true, provider: "Gmail", dkim: "pass", reason: privateText },
  stats: { domainReviewRequired: false, unknown: privateText },
  scanCoverage: { mode: "full", completed: ["Links", privateText] },
  actionAssurance: { summaryDecision: "VERIFY_FIRST", actions: [{ reason: privateText }] }
};

for (const managed of [false, true]) {
  test("Athena sends only the current question and consented structured fields, managed=" + managed, async () => {
    const sent = [];
    const { data, context } = workerHarness({ athenaGeminiApiKey: "fixture" }, async (url, opts) => {
      if (opts.method === "GET") return { ok: managed, json: async () => ({ ok: true, service: "athena", configured: true }) };
      sent.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ answer: "OK", candidates: [{ content: { parts: [{ text: "OK" }] } }] }) };
    });
    const payload = { question: "What is SPF?", history: [{ role: "model", text: privateText }],
      evidence: { score: 80, outcome: "WARNING_BANNER", riskLabels: ["links", privateText], sender: privateText } };
    for (const consent of [false, true, false]) {
      data.athenaEvidenceConsent = consent;
      const result = await context.askAthenaGeneralAi(payload);
      const request = JSON.stringify(sent.at(-1));
      assert.equal(result.mode, managed ? "managed_gateway" : "personal_key");
      assert(request.includes(payload.question));
      assert(!request.includes(privateText), "a prior turn or free-text field left the worker");
      assert.equal(request.includes("WARNING_BANNER"), consent);
      assert.equal(result.evidenceIncluded, consent);
    }
    data.athenaEvidenceConsent = true;
    await context.askAthenaGeneralAi({ ...payload, testOnly: true });
    assert(!JSON.stringify(sent.at(-1)).includes("WARNING_BANNER"));
  });
}

for (const type of ["GET_TELEMETRY", "GET_SCANS"]) {
  test(type + " denies by default, minimizes fields and respects revocation", async () => {
    const { send, data } = workerHarness({ lastScan: scan, scanResultsByEmail: { [privateText]: scan },
      privacyActivityLog: [{ domain: privateText }] });
    const read = (sender = dashboard) => send("external", { type }, sender);
    assert.equal((await send("external", { type: "PING" }, dashboard)).ok, true);
    assert.equal((await read()).ok, false);
    data.dashboardSharingEnabled = true;
    const result = await read();
    assert.equal(result.ok, true);
    assert(!JSON.stringify(result).includes(privateText));
    assert.deepEqual(Object.keys(result.telemetry), ["lastScan"]);
    const value = result.telemetry.lastScan;
    assert.equal(value.score, 80);
    assert.equal(value.scanId, scan.scanId);
    assert.equal(value.summary.sender[0].delta, -20);
    assert.equal(value.messageAuthentication.dkim, "pass");
    assert.equal(value.actionAssurance.summaryDecision, "VERIFY_FIRST");
    for (const url of ["http://localhost:5173/", "https://argus-theta-three.vercel.app:9443/", "https://other.example/"]) {
      assert.equal((await read({ url })).ok, false);
    }
    data.dashboardSharingEnabled = false;
    const stopped = await read();
    assert.equal(stopped.ok, false);
    assert.equal(stopped.telemetry, undefined);
    data.dashboardSharingEnabled = "true";
    assert.equal((await read()).ok, false);
  });
}

test("Summary fields are explicitly bounded, including nested values and the Outlook Web provider label", async () => {
  const modified = { ...scan, messageAuthentication: { ...scan.messageAuthentication, provider: "Outlook Web" } };
  const { send } = workerHarness({ lastScan: modified, dashboardSharingEnabled: true });
  const read = sender => send("external", { type: "GET_SCANS" }, { ...dashboard, ...sender });
  assert.equal((await read({ frameId: 1 })).ok, false);
  assert.equal((await read({ origin: "https://different.test" })).ok, false);
  const packet = await read({ frameId: 0 });
  assert.equal(packet.schema, "aegis.dashboard-summary.v1");
  const { lastScan } = packet.telemetry;
  assert.equal(lastScan.messageAuthentication.provider, "Outlook Web");
  const keys = (obj, expected) => assert.deepEqual(Object.keys(obj).sort(), expected.split(" ").sort());
  keys(lastScan, "scanId engineVersion mailProvider sender subject score outcome summary scanCoverage stats messageAuthentication actionAssurance");
  keys(lastScan.summary, "sender content ai links attachments platform");
  keys(lastScan.summary.sender[0], "label delta");
  keys(lastScan.messageAuthentication, "available provider spf dkim dmarc");
  keys(lastScan.stats, "domainReviewRequired");
  keys(lastScan.scanCoverage, "mode retryDomainChecks");
  keys(lastScan.actionAssurance, "summaryDecision");
  assert.equal(lastScan.subject, "Scan summary");
  assert.equal(lastScan.sender, "Private sender");
});
