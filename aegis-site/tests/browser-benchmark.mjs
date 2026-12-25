import { chromium } from "playwright";
import { preview } from "vite";
const live = process.argv.includes("--production");
const server = live
  ? null
  : await preview({
      preview: { host: "127.0.0.1", port: 4209, strictPort: true },
    });
const origin = live
  ? "https://argus-theta-three.vercel.app"
  : "http://127.0.0.1:4209";
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
console.log(
  origin,
  browser.version(),
  "median of three fresh profiles per route, unthrottled",
);
try {
  for (const view of [
    "home",
    "dashboard",
    "architecture",
    "resources",
    "scorecard",
  ]) {
    const samples = [];
    for (let run = 0; run < 3; run++) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      await page.addInitScript(() => {
        window.paintStats = { lcp: 0, shift: 0 };
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            window.paintStats.lcp = e.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            if (!e.hadRecentInput) window.paintStats.shift += e.value;
        }).observe({ type: "layout-shift", buffered: true });
      });
      await page.goto(origin + "/?view=" + view);
      await page.locator("h1").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      const metrics = await page.evaluate(() => {
        const resources = performance.getEntriesByType("resource");
        if (resources.some((e) => /harfbuzz|\.ttf/.test(e.name)))
          throw Error("Report assets loaded before export");
        return {
          firstContentMs: performance.getEntriesByName(
            "first-contentful-paint",
          )[0]?.startTime,
          largestContentMs: window.paintStats.lcp,
          shiftSum: window.paintStats.shift,
          resourceKiB:
            resources.reduce((n, e) => n + e.encodedBodySize, 0) / 1024,
        };
      });
      samples.push(metrics);
      await page.close();
    }
    console.log(
      view,
      Object.fromEntries(
        Object.keys(samples[0]).map((k) => [
          k,
          +samples
            .map((s) => s[k])
            .sort((a, b) => a - b)[1]
            .toFixed(3),
        ]),
      ),
    );
  }
} finally {
  await browser.close();
  server?.httpServer.close();
}
