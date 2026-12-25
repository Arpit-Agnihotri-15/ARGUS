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
          "rgb(255, 250, 241)",
        );
        await expect(page.getByLabel("Toggle theme")).toHaveCSS(
          "background-color",
          "rgb(255, 250, 241)",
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
    await expect(page.locator(".analysis-bar").first()).toContainText("34.3");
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
    await page
      .locator(".scan-row")
      .filter({ hasText: /URGENT: Verify/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Evidence record" }),
    ).toBeVisible();
    const stages = page.locator(".layers button");
    await expect(stages).toHaveCount(6);
    const positions = await stages.evaluateAll((els) =>
      els.map((el) => el.offsetTop),
    );
    expect(new Set(positions).size).toBe(2);
    for (let i = 0; i < 6; i++) {
      await stages.nth(i).click();
      const detail = page.locator(".layer-detail");
      await expect(detail).toContainText("M" + i);
      if (i === 2) await expect(detail).toContainText("Domain registered");
      if (i % 2) await detail.getByText("Back", { exact: true }).click();
      else await page.keyboard.press("Escape");
      await expect(detail).toHaveCount(0);
    }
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
    const file = await download;
    expect(file.suggestedFilename()).toContain("Simulation");
    const pdf = (await readFile(await file.path())).toString("ascii");
    expect(pdf).toContain("U+0430");
    expect(pdf).toContain("/NotoSans-Regular");
    expect(pdf).toContain("/ActualText");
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
    .getByRole("group", { name: /Illustrative globe/ })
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
    .getByRole("button", { name: /Domain Intelligence/i })
    .first()
    .click();
  await expect(page.getByText("Stage M2", { exact: true })).toBeVisible();
  await page.getByText("Setup guide", { exact: true }).click();
  await expect(page.locator("#help")).toBeInViewport();
  await page.getByLabel("Scenario type").selectOption("clean");
  await expect(page.locator("#casestudy details")).toHaveCount(2);
});
test("scroll choreography follows the system preference and cleans up on navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const pin = page.locator(".pin-spacer");
  await expect(pin).toHaveCount(1);
  const words = page.locator(".reading .word");
  await expect
    .poll(() =>
      words.last().evaluate((el) => parseFloat(getComputedStyle(el).opacity)),
    )
    .toBeLessThan(0.2);
  await page
    .locator(".reading")
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  await expect
    .poll(() =>
      words.first().evaluate((el) => parseFloat(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.95);
  await page.locator(".domain-story").evaluate((el) =>
    window.scrollTo({
      top: scrollY + el.getBoundingClientRect().top,
      behavior: "instant",
    }),
  );
  await expect
    .poll(() =>
      page
        .locator(".domain-copy")
        .evaluate((el) => getComputedStyle(el).position),
    )
    .toBe("fixed");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pin).toHaveCount(0);
  await expect(words.last()).toHaveCSS("opacity", "1");
  await expect(page.getByLabel("Rotate globe")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(pin).toHaveCount(1);
  await page.getByRole("button", { name: "Technology", exact: true }).click();
  await expect(pin).toHaveCount(0);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(pin).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(pin).toHaveCount(0);
  expect(
    await page
      .locator(".headline-line")
      .evaluateAll((lines) =>
        lines.every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
  ).toBe(true);
});

for (const width of [375, 1366])
  test(
    "team spotlight and keyboard navigation at " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({
        reducedMotion: width === 375 ? "reduce" : "no-preference",
      });
      await page.goto("/?view=scorecard#team");
      const team = page.locator("#team");
      await expect(team).toBeInViewport();
      const roster = team.locator(".roster button");
      await expect(roster).toHaveCount(6);
      for (let i = 0; i < 6; i++) {
        const button = roster.nth(i);
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(team.locator("h3")).toHaveText(
          await button
            .locator("span")
            .evaluate((el) => el.firstChild.textContent),
        );
      }
      await page.keyboard.press("ArrowRight");
      await expect(roster.first()).toBeFocused();
      await expect(team.locator("h3")).toHaveText("Archit Shrivastava");
      await page.getByLabel("Previous team member").click();
      await expect(team.locator("h3")).toHaveText("Neha Gupta");
      await page.getByLabel("Next team member").click();
      await expect(team.locator("h3")).toHaveText("Archit Shrivastava");
      await page.getByLabel("Toggle theme").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    },
  );

test("extension provider results and DNS policy are labeled separately", async ({
  page,
}) => {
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
                    email: "staff@example.org",
                    subject: "Provider test",
                    messageAuthentication: {
                      available: true,
                      provider: "Gmail",
                    },
                    stats: {
                      messageSpfStatus: "pass",
                      messageDkimStatus: "pass",
                      messageDmarcStatus: "pass",
                      spfStatus: "published",
                      dkimStatus: "unavailable",
                      dmarcStatus: "none",
                    },
                  },
                },
              },
        );
      },
    };
  });
  await page.goto("/?view=dashboard");
  await page.getByText("Provider test").click();
  await page.locator(".layers button").nth(1).click();
  const detail = page.locator(".layer-detail");
  await expect(detail).toContainText("Gmail");
  await expect(
    detail.locator("dl").first().getByText("pass", { exact: true }),
  ).toHaveCount(3);
  await expect(detail.locator("dl").last()).toContainText("published");
});
test("search scopes metrics and makes the scan list reachable", async ({
  page,
}) => {
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByPlaceholder("Search sender or subject").fill("Aadhaar");
  await expect(page.locator(".metrics")).toContainText("48");
  await expect(page.locator(".metrics")).not.toContainText("34.3");
  await expect(page.locator(".dot")).toHaveCount(1);
  await page
    .getByPlaceholder("Search sender or subject")
    .fill("no-such-record");
  await expect(page.locator(".dot")).toHaveCount(0);
  await page.getByText(/Clear filters/).click();
  await page.getByRole("button", { name: /Review flagged/ }).click();
  await expect(page.locator(".scan-row")).toHaveCount(4);
});
test("setup links to the official build and permissions", async ({ page }) => {
  await page.goto("/?view=scorecard#help");
  await expect(
    page.getByRole("link", { name: "Download AEGIS.zip" }),
  ).toHaveAttribute("href", /ARGUS\/releases\/latest\/download\/AEGIS.zip/, {
    timeout: 3000,
  });
  await expect(
    page.getByRole("link", { name: "Review permissions" }),
  ).toBeVisible();
});

test("evidence views, resources and mobile review", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText("Hide analytics").click();
  await page.getByText(/Explore evidence/).click();
  const menu = page.getByLabel("Evidence view");
  for (let index = 0; index < 9; index++) {
    await menu.selectOption({ index });
    await expect(page.locator(".evidence-groups")).toBeVisible();
    if (index < 8) await expect(page.locator(".audit-matrix")).toBeVisible();
    if (index === 7)
      await expect(page.locator(".audit-matrix tbody tr")).toHaveCount(7);
  }
  await page.locator(".evidence-groups button").first().click();
  await page.getByText("Score calculation and evidence sources").click();
  await expect(page.getByText("Fictional demonstration")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Privacy", { exact: true }).click();
  await expect(page.locator("#research")).toContainText("16 of 23");
});
test("phone heatmap fits and printable report keeps original Unicode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText(/Explore evidence/).click();
  await page.getByLabel("Evidence view").selectOption("Risk by hour");
  expect(
    await page
      .locator(".matrix-scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  const pending = page.waitForEvent("popup");
  await page.getByText("Print with system fonts").click();
  const tab = await pending;
  await expect(tab.locator("body")).toContainText("pаypal-security.com");
  await expect(tab.locator("article")).toHaveCount(6);
});
test("restore tool and investigation focus", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Technology", exact: true }).click();
  const profiles = page.getByRole("button", {
    name: "Sensitivity",
    exact: true,
  });
  await profiles.click();
  await page.reload();
  await expect(profiles).toHaveAttribute("aria-pressed", "true", {
    timeout: 2000,
  });
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText("Explore 84 fictional messages").click();
  const row = page.locator(".scan-row").first();
  await row.click();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});
test("open verdict warns when a rescan changes the outcome", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.chrome = window.chrome || {};
    window.chrome.runtime = {
      sendMessage(id, msg, reply) {
        const latest = window.changeScan;
        reply(
          msg.type === "PING"
            ? { ok: true, version: "1.43.5" }
            : {
                ok: true,
                telemetry: {
                  scanResultsByEmail: {
                    "x@example.org": {
                      ts: latest ? 2 : 1,
                      messageIdentityKey: "m1",
                      scanId: latest ? "b" : "a",
                      mailProvider: "gmail",
                      score: latest ? 20 : 92,
                      outcome: latest ? "QUARANTINE" : "SAFE_INBOX",
                      subject: "Rescan",
                    },
                  },
                },
              },
        );
      },
    };
  });
  await page.goto("/?view=dashboard");
  await page.locator(".scan-row").first().click();
  await page.evaluate(() => (window.changeScan = true));
  await expect(page.getByText(/Newer scan available/)).toBeVisible({
    timeout: 10000,
  });
  await page.getByText("View latest scan").click();
  await expect(page.getByText(/Compare scans/)).toBeVisible();
  await expect(page.locator(".scan-row")).toHaveCount(1);
});
test("retired dashboard chunk reloads once and preserves route", async ({
  page,
}) => {
  let requests = 0;
  await page.route(/SocDashboard-.*\.js$/, (route) =>
    ++requests === 1
      ? route.fulfill({ status: 404, body: "Gone" })
      : route.continue(),
  );
  await page.goto("/?view=dashboard", { waitUntil: "commit" });
  await expect(page.getByText("Explore demo")).toBeVisible({ timeout: 12000 });
  expect(requests).toBe(2);
  await page.route(/SocDashboard-.*\.js$/, (route) => route.abort());
  await page.reload();
  await expect(page.getByText("Reload this view")).toBeVisible();
});
test("evidence columns stay aligned across all matrices", async ({ page }) => {
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText(/Explore evidence/).click();
  for (const width of [1440, 820, 375]) {
    await page.setViewportSize({ width, height: 850 });
    for (let index = 0; index < 8; index++) {
      await page.getByLabel("Evidence view").selectOption({ index });
      const table = page.locator(".audit-matrix");
      expect(
        await table.evaluate((t) => {
          if (t.parentElement.scrollWidth > t.parentElement.clientWidth + 1)
            return false;
          if (innerWidth <= 640 && t.classList.contains("outcome-table"))
            return [...t.querySelectorAll("td")].every((c) => c.dataset.label);
          return [...t.tHead.rows[0].cells].every(
            (c, i) =>
              Math.abs(
                c.getBoundingClientRect().x -
                  t.tBodies[0].rows[0].cells[i].getBoundingClientRect().x,
              ) < 1,
          );
        }),
      ).toBe(true);
    }
  }
});
test("review the oldest demo records and group timestamps", async ({
  page,
}) => {
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText("Explore 84 fictional messages").click();
  await page.getByLabel("Timeline window").selectOption("48");
  await page.getByText("← Older").click();
  await expect(page.getByText(/Scans 49–84 of 84/)).toBeVisible();
  await page.getByText("Inspect individual timestamps").click();
  await expect(
    page.getByRole("heading", { name: /Mean trust/ }).first(),
  ).toBeVisible();
  await page.getByLabel("Timeline window").selectOption("250");
  await expect(page.locator(".trend .dot")).toHaveCount(84);
});
test("provider counts open the matching investigations", async ({ page }) => {
  await page.goto("/?view=dashboard");
  await page.getByText("Explore demo").click();
  await page.getByText("Explore 84 fictional messages").click();
  await page.getByText(/Explore evidence/).click();
  await page.getByLabel("Evidence view").selectOption("Providers");
  await page
    .getByRole("button", { name: /gmail · Quarantine · 21 messages/i })
    .click();
  await expect(page.locator(".evidence-message")).toHaveCount(21);
  await page.locator(".evidence-message").first().click();
  await expect(
    page.getByText("Score calculation and evidence sources"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Clear selection", { exact: true }).click();
  await expect(page.locator(".evidence-message")).toHaveCount(0);
});
test("download wraps long multilingual subjects across readable lines", async ({
  page,
}) => {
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
                    subject: "भुगतान की पुष्टि करें ".repeat(12),
                    score: 82,
                  },
                },
              },
        );
      },
    };
  });
  await page.goto("/?view=dashboard");
  await page.locator(".scan-row").first().click();
  const pending = page.waitForEvent("download");
  await page.getByRole("dialog").getByText("Download PDF").click();
  const pdf = (await readFile(await (await pending).path())).toString("ascii");
  expect(pdf).toContain("/FontFile2");
  expect(pdf).toContain("/NotoSansDevanagari-Regular");
  expect(pdf.split("/ActualText").length).toBeGreaterThan(2);
});

test("study viewer isolates provider counts and rejects inconsistent reports", async ({
  page,
}) => {
  await page.goto("/?view=resources");
  await page.getByText("Review a mailbox study").click();
  const input = page.getByLabel(/Study report/);
  const upload = (data) =>
    input.setInputFiles({
      name: "study.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  const one = { tp: 1, fp: 0, tn: 1, fn: 0 },
    none = { tp: 0, fp: 0, tn: 0, fn: 0 };
  const all = {
    scans: 2,
    warningOrQuarantine: one,
    quarantineOnly: { ...one, tp: 0, fn: 1 },
  };
  const data = {
    version: "1.43.5",
    planned: 3,
    missing: ["held"],
    complete: false,
    all,
    gmail: all,
    outlook: { scans: 0, warningOrQuarantine: none, quarantineOnly: none },
  };
  await upload(data);
  await expect(page.getByText(/Incomplete study/)).toBeVisible();
  await page
    .getByRole("combobox", { name: "Mail provider" })
    .selectOption("outlook");
  await expect(page.getByText(/Phishing detected · No cases/)).toHaveCount(2);
  await upload({ ...data, planned: 4 });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText(/Incomplete study/)).toHaveCount(0);
  await upload(data);
  await page.getByText("Clear report").click();
  await expect(input).toBeFocused();
});
