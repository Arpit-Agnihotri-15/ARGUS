// Run after npm run build. A temporary Chromium profile and local build keep this test offline.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
const extension = process.argv[2]
  ? path.resolve(process.argv[2])
  : fileURLToPath(new URL("../../aegis-extension", import.meta.url));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [
    "--disable-extensions-except=" + extension,
    "--load-extension=" + extension,
  ],
});
try {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: 12000 }));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const origin = "https://argus-theta-three.vercel.app";
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ status: 503, json: { ok: false } });
    if (url.origin !== origin) return route.abort();
    const file = path.resolve(
      dist,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (!file.startsWith(dist)) return route.abort();
    return route.fulfill({ path: file });
  });
  for (const [provider, outage, review = false] of [
    ["Gmail", false],
    ["Outlook Web", false],
    ["Gmail", true],
    ["Outlook Web", true],
    ["Gmail", true, true],
    ["Outlook Web", true, true],
  ]) {
    const result = await worker.evaluate(
      async ([provider, outage, review]) => {
        const text = "Here are the notes from our team meeting.";
        const aiClassification = await classifyEmailLanguage(text, text.length);
        if (review)
          Object.assign(aiClassification, {
            available: true,
            probability: 0.96,
            probabilityPercent: 96,
            band: "high",
            strongestSafeTerms: [],
          });
        const scan = computeTrustScore({
          contentText: text,
          aiClassification,
          messageAuthentication: {
            available: true,
            provider,
            spf: "pass",
            dkim: "pass",
            dmarc: "pass",
          },
          domainAgeDays: outage ? null : 500,
          dkimSpfPass: outage ? null : true,
          dmarc: outage ? null : { published: true, policy: "reject" },
        });
        scan.scanCoverage = {
          mode: "full",
          completed: [
            "Message content",
            "SPF/DMARC posture",
            "Sender-domain age",
          ],
          unavailable: [],
        };
        reconcileDomainCoverage(scan, false);
        const lastScan = {
          ...scan,
          scanId: crypto.randomUUID(),
          mailProvider: provider === "Gmail" ? "gmail" : "outlook",
          email: "review@example.test",
          subject: provider + " controlled case",
          ts: Date.now(),
        };
        await chrome.storage.local.set({ lastScan });
        return {
          language: aiClassification.available,
          version: chrome.runtime.getManifest().version,
          id: chrome.runtime.id,
        };
      },
      [provider, outage, review],
    );
    assert(result.language);
    const popup = await context.newPage();
    await popup.goto("chrome-extension://" + result.id + "/popup/popup.html");
    const report = await popup.evaluate(async () =>
      buildScanReport((await chrome.storage.local.get("lastScan")).lastScan),
    );
    assert.equal(
      report.mailProvider,
      provider === "Gmail" ? "gmail" : "outlook",
    );
    assert(report.scanId);
    assert.equal(report.outcome, review ? "WARNING_BANNER" : "SAFE_INBOX");
    assert.equal(report.statistics.domainReviewRequired, review);
    assert.equal(report.coverage.mode, outage ? "partial" : "full");
    assert.equal(report.version, result.version);
    assert.equal(report.statistics.messageDkimStatus, "pass");
    await popup.close();
    await page.goto(origin + "/?view=dashboard");
    await page
      .getByText(provider + " controlled case", { exact: true })
      .last()
      .click();
    assert.equal(
      await page.getByText(/Domain checks incomplete/).count(),
      outage ? 1 : 0,
    );
    const calculation = page.getByText(
      "Score calculation and evidence sources",
    );
    await calculation.click();
    const description = await calculation
      .locator("..")
      .locator("p")
      .first()
      .innerText();
    assert(description.includes("Final " + report.score + "/100"), description);
    assert(!description.includes("Unexplained difference"), description);
    await calculation.click();
    if (review) {
      await page.getByText(/High-risk wording coincided/).waitFor();
      await page.locator(".layers button").nth(3).click();
      assert(
        (await page.locator(".layer-detail").innerText()).includes(
          "Review required",
        ),
      );
      await page.keyboard.press("Escape");
    }
    await page.locator(".layers button").nth(1).click();
    const dialog = page.locator(".layer-detail");
    assert((await dialog.innerText()).includes(provider));
    assert.equal(
      await dialog
        .locator("dl")
        .first()
        .getByText("pass", { exact: true })
        .count(),
      3,
    );
    console.log(
      "PASS",
      result.version,
      result.id,
      provider,
      "worker, scoring, storage, telemetry and dashboard",
    );
  }
} finally {
  await context.close();
}
