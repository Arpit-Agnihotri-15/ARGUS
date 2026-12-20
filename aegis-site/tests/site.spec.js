import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
for (const width of [375, 820, 1366])
  test("views and reports at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    for (const [view, heading] of Object.entries({
      home: "Know what",
      architecture: "How the checks",
      scorecard: "About A.E.G.I.S.",
      dashboard: "Security dashboard",
    })) {
      await page.goto("/?view=" + view);
      await expect(page.locator("h1")).toContainText(heading);
      if (view === "dashboard") {
        await expect(page.locator("html")).toHaveClass("light");
        await expect(page.locator(".sheet").first()).toHaveCSS(
          "background-color",
          "rgb(255, 255, 255)",
        );
        await expect(page.getByLabel("Toggle theme")).toHaveCSS(
          "background-color",
          "rgb(255, 255, 255)",
        );
      }
      if (process.env.REVIEW)
        await page.screenshot({
          path: "test-results/" + view + width + ".png",
        });
      await page.getByLabel("Toggle theme").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        view,
      ).toBeLessThanOrEqual(width);
    }
    await page.getByText("Explore demo").click();
    await expect(page.getByText("Scans (6)")).toBeVisible();
    if (process.env.REVIEW)
      await page.screenshot({ path: "test-results/scans" + width + ".png" });
    await page.getByRole("button", { name: "Ranges", exact: true }).click();
    await page.locator(".analysis-bar").last().click();
    await expect(page.getByText("Scans (2)")).toBeVisible();
    await page.getByText(/Clear filters/).click();
    await page.getByRole("button", { name: "Findings", exact: true }).click();
    await page.getByRole("button", { name: "Mean trust" }).click();
    await expect(page.locator(".analysis-bar").first()).toContainText("25.0");
    await page.locator(".analysis-bar").first().click();
    await expect(page.getByText("Scans (3)")).toBeVisible();
    await page.getByText(/Clear filters/).click();
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.locator(".analysis-bar").filter({ hasText: "BLOCKED" }).click();
    await expect(page.getByText("Scans (3)")).toBeVisible();
    await page.getByText(/Clear filters/).click();
    await page.getByRole("button", { name: "Trend", exact: true }).click();
    await page.locator(".dot").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByText("← Previous").click();
    await expect(page.getByRole("dialog")).toContainText("5 of 6");
    await page.getByLabel("Close investigation").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    await page
      .getByLabel("Search sender or subject")
      .fill("billing information");
    await page.getByText(/URGENT: Verify/).click();
    await expect(page.getByText("Evidence record")).toBeVisible();
    if (process.env.REVIEW)
      await page.screenshot({ path: "test-results/details" + width + ".png" });
    expect(
      await page
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    const snapshot = page.waitForEvent("download");
    await page.getByText("Download JSON").click();
    const bytes = await readFile(await (await snapshot).path());
    const checksum = createHash("sha256").update(bytes).digest("hex");
    await expect(page.getByText(checksum)).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("dialog").getByText("Download PDF").click();
    expect((await download).suggestedFilename()).toContain("Simulation");
    expect(errors).toEqual([]);
  });
test("extension contract and clear", async ({ page }) => {
  await page.addInitScript(() => {
    window.chrome = window.chrome || {};
    window.chrome.runtime = {
      sendMessage(id, msg, reply) {
        reply(
          msg.type === "PING"
            ? { ok: true }
            : {
                ok: true,
                telemetry: {
                  lastScan: {
                    sender: "staff@example.org",
                    subject: "Test message",
                    score: 100,
                  },
                },
              },
        );
      },
    };
  });
  await page.goto("/?view=dashboard");
  await page.getByText("Test message").click();
  await expect(page.getByText("Extension · Snapshot · Unknown")).toBeVisible();
  await expect(
    page.getByText("Unavailable", { exact: true }).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Clear tab history").click();
  await expect(page.getByText("Waiting for the first scan")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("aegis_session_scans")),
  ).toBeNull();
});
test("local demonstrations stay independent of extension", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Payment request", exact: true })
    .click();
  await expect(
    page.getByText("Robert Chen (CFO)", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Verify first", exact: true }).click();
  await expect(page.getByText(/BLOCKED · Trust 22/)).toBeVisible();
  await page.getByText("Why this result?").click();
  await page.getByLabel("Domain to inspect").fill("pаypal.com");
  await expect(page.getByText(/LOOKALIKE FOUND/)).toBeVisible();
  await expect(page.locator(".glyph")).toContainText("U+0430");
  await page.getByRole("button", { name: /Character 1,/ }).click();
  await expect(page.locator(".glyph")).toContainText("U+0070");
  await page.getByLabel("Domain to inspect").fill("example.org");
  await expect(page.getByText("NO MATCH IN SAMPLE MAP")).toBeVisible();
  await page.getByText("Technology", { exact: true }).click();
  await page
    .getByRole("button", { name: "Score a message", exact: true })
    .click();
  await page.getByLabel("Example email text").fill("urgent wire transfer");
  await page.getByText("Analyze message", { exact: true }).click();
  await expect(page.getByText("Demo risk score:")).toBeVisible();
  await page.getByRole("button", { name: "Signals", exact: true }).click();
  await expect(page.getByText("Which signals matter?")).toBeVisible();
  await page.getByRole("button", { name: "Sensitivity", exact: true }).click();
  await expect(page.getByText("Compare sensitivity profiles")).toBeVisible();
  await page
    .getByRole("button", { name: "Score a message", exact: true })
    .click();
  await expect(page.getByLabel("Example email text")).toHaveValue(
    "urgent wire transfer",
  );
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await page.getByRole("button", { name: /Run simulation/ }).click();
  await expect(page.getByText(/FINAL VERDICT/)).toBeVisible({ timeout: 8000 });
});
test("disconnect keeps last snapshot labeled and pauses collection", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.chrome = window.chrome || {};
    window.chrome.runtime = {
      sendMessage(id, msg, reply) {
        reply(
          msg.type === "PING"
            ? { ok: !window.offline }
            : {
                ok: true,
                telemetry: {
                  scanResultsByEmail: {
                    "sample@example.org": {
                      subject: "One scan",
                      ts: 100,
                      score: 0,
                      outcome: "QUARANTINE",
                    },
                  },
                },
              },
        );
      },
    };
  });
  await page.goto("/?view=dashboard");
  await expect(
    page.locator(".scan-row").filter({ hasText: "One scan" }),
  ).toBeVisible();
  await page.evaluate(() => (window.offline = true));
  await expect(page.getByText(/Disconnected · Last sync/)).toBeVisible({
    timeout: 12000,
  });
  await expect(
    page.locator(".scan-row").filter({ hasText: "One scan" }),
  ).toBeVisible();
  await page.getByText("Pause", { exact: true }).click();
  await expect(page.getByText("Resume")).toBeVisible();
});
test("legacy browser records are never promoted to live scans", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "aegis_session_scans",
      JSON.stringify([{ subject: "Old scan", outcome: "SAFE_INBOX" }]),
    ),
  );
  await page.goto("/?view=dashboard");
  await expect(page.getByText("Waiting for the first scan")).toBeVisible();
  await expect(page.getByText("Old scan")).toHaveCount(0);
  await page.getByText("Delete old history").click();
  expect(
    await page.evaluate(() => localStorage.getItem("aegis_session_scans")),
  ).toBeNull();
});
test("phone navigation, motion controls and technology tools", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByLabel("Rotate globe").click();
  await page.getByLabel("Pause globe").click();
  await page.getByText("Menu", { exact: true }).click();
  await page.getByRole("button", { name: "Technology", exact: true }).click();
  for (const name of [
    "Score a message",
    "Signals",
    "Sensitivity",
    "Pipeline",
  ]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      name,
    ).toBeLessThanOrEqual(360);
  }
  await page
    .getByRole("button", { name: /Domain Intelligence/ })
    .first()
    .click();
  await expect(page.getByText("Stage M2", { exact: true })).toBeVisible();
  await page.getByText("Setup guide", { exact: true }).click();
  await expect(page.locator("#help")).toBeInViewport();
  await page.getByLabel("Scenario type").selectOption("clean");
  await expect(page.locator("#casestudy details")).toHaveCount(2);
});
