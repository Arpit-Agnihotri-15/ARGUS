import { readScans, merge } from "../src/evidence.ts";
const input = {
  scanResultsByEmail: Object.fromEntries(
    Array.from({ length: 250 }, (_, i) => [
      "sample" + i + "@example.org",
      {
        ts: i + 1,
        subject: "Demo",
        summary: { signal: [{ label: "sample" }] },
      },
    ]),
  ),
};
const times = [];
for (let i = 0; i < 110; i++) {
  const start = performance.now();
  const records = merge([], readScans(input));
  if (records.length !== 250) throw Error("Missing scan");
  if (i >= 10) times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
console.log({
  node: process.version,
  platform: process.platform,
  operation: "normalize and merge 250 synthetic website records",
  medianMs: times[49],
  p95Ms: times[94],
});
