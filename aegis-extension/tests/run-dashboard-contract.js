// Optional offline compatibility check. Uses real popup, model, worker and
// built website code. Chromium's extension APIs and all network I/O are mocked.
// Usage: node tests/run-dashboard-contract.js [site directory] [unpacked ZIP]
const assert = require("node:assert/strict");
const path = require("node:path");
const { workerHarness } = require("./worker-harness");
const root = path.resolve(process.argv[3] || path.join(__dirname, ".."));
const site = path.resolve(process.argv[2] || path.join(__dirname, "../../aegis-site"));
const { chromium } = require(require.resolve("playwright", { paths: [site] }));
const origin = "https://argus-theta-three.vercel.app";
const popupOrigin = "https://popup.test";
const marker = "private@example.test";
const subject = "Private fixture subject";
const worker = workerHarness({}, async url => {
  if (url === "chrome-extension://fixture/ai/aegis_phishing_model.json") {
    return { ok: true, json: async () => require(path.join(root, "ai/aegis_phishing_model.json")) };
  }
  return { ok: false, status: 503 };
}, root);
const external = type => worker.send("external", { type }, { url: origin + "/", origin, frameId: 0 });

async function prepare(provider, outage, review) {
  const text = "Here are the notes from our team meeting.";
  const ai = await worker.context.classifyEmailLanguage(text, text.length);
  assert(ai.available);
  if (review) Object.assign(ai, { probability: 0.96, probabilityPercent: 96, band: "high" });
  const scan = worker.context.computeTrustScore({
    contentText: text, aiClassification: ai,
    messageAuthentication: { available: true, provider, spf: "pass", dkim: "pass", dmarc: "pass" },
    domainAgeDays: outage ? null : 500, dkimSpfPass: outage ? null : true,
    dmarc: outage ? null : { published: true, policy: "reject" }
  });
  worker.context.buildScanCoverage(scan, { contentText: text });
  const record = {
    ...scan, email: marker, subject, scanId: crypto.randomUUID(), mailProvider: provider === "Gmail" ? "gmail" : "outlook",
    messageIdentityKey: "fixture-id", messageSnapshotKey: "snapshot", subjectKey: subject.toLowerCase(),
    cacheRevision: 0
  };
  assert.equal((await worker.send("internal", { type: "STORE_SCAN", record, key: "fixture" })).stale, false);
  return record;
}

async function run(browser) {
  const ui = await browser.newContext({ serviceWorkers: "block" });
  ui.setDefaultTimeout(6000);
  const errors = [];
  ui.on("weberror", e => errors.push(e.error().message));
  await ui.route("**/*", route => {
    const url = new URL(route.request().url());
    if (![origin, popupOrigin].includes(url.origin) || url.pathname.startsWith("/api/")) return route.abort();
    const base = url.origin === origin ? path.join(site, "dist") : root;
    const file = path.resolve(base, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
    return file.startsWith(base + path.sep) ? route.fulfill({ path: file }) : route.abort();
  });
  const popup = await ui.newPage();
  const page = await ui.newPage();
  const local = worker.context.chrome.storage.local;
  await popup.exposeFunction("localRead", keys => local.get(keys));
  await popup.exposeFunction("localWrite", patch => local.set(patch));
  await popup.exposeFunction("askWorker", msg => worker.send("internal", msg));
  await popup.addInitScript(({ manifest, marker, subject }) => {
    window.chrome ||= {};
    chrome.runtime = { getManifest: () => manifest, sendMessage: (m, cb) => window.askWorker(m).then(cb) };
    chrome.storage = { local: { get: window.localRead, set: window.localWrite }, onChanged: { addListener() {} } };
    chrome.tabs = {
      query: async () => [{ id: 1, url: "https://mail.google.com/" }],
      sendMessage: (_, msg, cb) => cb({ emails: [marker], messages: [{
        email: marker, subject, messageIdentityKey: "fixture-id", messageSnapshotKey: "snapshot", scanStorageKey: "fixture"
      }] })
    };
  }, { manifest: worker.context.chrome.runtime.getManifest(), marker, subject });
  await page.exposeFunction("bridge", external);
  await page.addInitScript(() => {
    window.chrome ||= {};
    chrome.runtime = { sendMessage: (_, msg, cb) => window.bridge(msg.type).then(cb) };
  });
  const toggle = popup.locator("#dashboardSharingEnabled");
  for (const provider of ["Gmail", "Outlook Web"]) {
    for (const [outage, review] of [[false, false], [true, false], [true, true]]) {
      const record = await prepare(provider, outage, review);
      await popup.goto(popupOrigin + "/popup/popup.html");
      await popup.locator(".pd-scan-coverage").waitFor();
      const report = await popup.evaluate(() => buildScanReport(currentResult));
      assert.equal(report.scanId, record.scanId);
      assert.equal(report.coverage.mode, outage ? "partial" : "full");
      assert.equal(report.outcome, review ? "WARNING_BANNER" : "SAFE_INBOX");
      await popup.locator('[data-tab="settings"]').click();
      assert.equal(await toggle.isChecked(), false);
      assert.equal((await external("PING")).ok, true);
      assert.equal((await external("GET_TELEMETRY")).code, "SHARING_DISABLED");
      await toggle.check();
      await popup.getByText(/Sharing is on\./).waitFor();
      const response = await external("GET_TELEMETRY");
      assert.equal(response.telemetry.lastScan.scanId, record.scanId);
      assert(!JSON.stringify(response).includes(marker) && !JSON.stringify(response).includes(subject));
      await page.goto(origin + "/?view=dashboard");
      await page.getByText("Scan summary", { exact: true }).last().click();
      const body = await page.locator("body").innerText();
      assert(!body.includes(marker) && !body.includes(subject));
      assert.equal(await page.getByText(/Domain checks incomplete/).count(), outage ? 1 : 0);
      const calculation = page.getByText("Score calculation and evidence sources");
      await calculation.click();
      const label = await calculation.locator("..").locator("p").first().innerText();
      assert(label.includes("Final " + report.score + "/100") && !label.includes("Unexplained difference"), label);
      await calculation.click();
      if (review) await page.getByText(/High-risk wording coincided/).waitFor();
      await page.locator(".layers button").nth(1).click();
      const dialog = page.locator(".layer-detail");
      assert((await dialog.innerText()).includes(provider));
      assert.equal(await dialog.locator("dl").first().getByText("pass", { exact: true }).count(), 3);
      await toggle.uncheck();
      await popup.getByText(/Sharing is off\./).waitFor();
      for (const type of ["GET_SCANS", "GET_TELEMETRY"]) {
        assert.equal((await external(type)).code, "SHARING_DISABLED");
      }
      console.log("PASS", provider, { outage, review }, "consent, popup, summary, score and revocation");
    }
  }
  await popup.locator("#clearCacheBtn").click();
  await popup.getByText("Cleared", { exact: true }).waitFor();
  assert.equal(worker.data.lastScan, undefined);
  assert.deepEqual(errors, []);
  await ui.close();
}

(async () => {
  const browser = await chromium.launch();
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
