import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4208, strictPort: true },
});
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  for (const view of [
    "home",
    "architecture",
    "dashboard",
    "resources",
    "scorecard",
  ]) {
    const context = await browser.newContext({
      reducedMotion: "reduce",
      viewport: { width: 375, height: 812 },
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4208/?view=" + view);
    await page.locator("h1").first().waitFor();
    if (view === "dashboard") {
      await page.getByText("Explore demo").click();
      await page.getByText(/Explore evidence/).click();
    }
    for (const width of [375, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      for (let i = 0; i < 2; i++) {
        const theme = await page.evaluate(() =>
          document.documentElement.classList.contains("light")
            ? "light"
            : "dark",
        );
        const result = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        const failures = result.violations.map((v) => [
          v.id,
          v.nodes.length,
          v.nodes.map((n) => n.target),
          v.nodes[0].failureSummary,
        ]);
        console.log(view, width, theme, JSON.stringify(failures));
        if (failures.length) process.exitCode = 1;
        await page.getByLabel("Toggle theme").click();
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
