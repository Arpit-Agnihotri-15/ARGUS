// Offline study. Report contents stay local. Output contains only aggregate counts and case IDs.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const version = require("../manifest.json").version;
const hash = (s) => createHash("sha256").update(s).digest("hex");
const ratio = (n, d) => (d ? +(n / d).toFixed(4) : null);
const providers = ["gmail", "outlook"];
// Two-sided Wilson score interval for independent binary observations.
function interval(hits, total) {
  if (!total) return null;
  const z = 1.959963984540054,
    p = hits / total,
    k = (z * z) / total;
  const center = (p + k / 2) / (1 + k);
  const radius = (z * Math.sqrt((p * (1 - p) + k / 4) / total)) / (1 + k);
  return [Math.max(0, center - radius), Math.min(1, center + radius)].map((n) =>
    Number(n.toFixed(6)),
  );
}
function metrics(rows, predict) {
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  const falseAlarms = [],
    misses = [];
  for (const r of rows) {
    const positive = predict(r);
    if (r.label === "phishing") {
      if (positive) tp++;
      else {
        fn++;
        misses.push(r.id);
      }
    } else if (positive) {
      fp++;
      falseAlarms.push(r.id);
    } else tn++;
  }
  return {
    tp,
    fp,
    tn,
    fn,
    accuracy: ratio(tp + tn, rows.length),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    falsePositiveRate: ratio(fp, fp + tn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    wilson95: {
      precision: interval(tp, tp + fp),
      recall: interval(tp, tp + fn),
      falsePositiveRate: interval(fp, fp + tn),
    },
    falseAlarms,
    misses,
  };
}
function summary(rows) {
  const times = rows
    .map((r) => r.ms)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const partial = rows.filter(
    (r) => !["full", "verified", "trusted"].includes(r.mode),
  );
  const evaluated = rows.filter((r) => r.hasLanguage);
  return {
    scans: rows.length,
    explicitGaps: rows.filter((r) => r.hasGaps).map((r) => r.id),
    partialOrOtherCoverage: partial.map((r) => r.id),
    timed: times.length,
    p95ReportedMs: times[Math.ceil(times.length * 0.95) - 1] ?? null,
    languageAvailable: evaluated.length,
    warningOrQuarantine: metrics(rows, (r) => r.outcome !== "SAFE_INBOX"),
    quarantineOnly: metrics(rows, (r) => r.outcome === "QUARANTINE"),
  };
}
function plan(cases) {
  assert(Array.isArray(cases) && cases.length > 0);
  const ids = new Set();
  for (const c of cases) {
    assert(
      /^[a-z0-9-]{1,32}$/i.test(c.id) &&
        typeof c.id === "string" &&
        !ids.has(c.id.toLowerCase()),
      "Use distinct anonymous case IDs",
    );
    ids.add(c.id.toLowerCase());
    assert(
      providers.includes(c.provider) &&
        ["legitimate", "phishing"].includes(c.label),
      "Check provider or label",
    );
  }
  return cases.map(({ id, provider, label }) => ({ id, provider, label }));
}
function study(cases, folder, expectedVersion = version) {
  const missing = [],
    rows = [],
    seen = new Set(),
    scans = new Set();
  for (const c of plan(cases)) {
    const file = path.join(folder, c.id + ".json");
    if (!fs.existsSync(file)) {
      missing.push(c.id);
      continue;
    }
    const report = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(
      report.mailProvider,
      c.provider,
      c.id + " wrong or missing mailbox provider",
    );
    const {
      product,
      version: build,
      outcome,
      reportId,
      score,
      scanDurationMs: ms,
    } = report;
    assert(
      product === "A.E.G.I.S." && build === expectedVersion,
      c.id + " wrong product/version",
    );
    assert(
      typeof reportId === "string" && reportId && !seen.has(reportId),
      c.id + " duplicate or missing export ID",
    );
    seen.add(reportId);
    assert(
      typeof report.scanId === "string" &&
        report.scanId &&
        !scans.has(report.scanId),
      c.id + " duplicate or missing scan ID",
    );
    scans.add(report.scanId);
    assert(
      Number.isFinite(score) &&
        score >= 0 &&
        score <= 100 &&
        outcome ===
          (score >= 85
            ? "SAFE_INBOX"
            : score >= 45
              ? "WARNING_BANNER"
              : "QUARANTINE"),
      c.id + " invalid decision",
    );
    assert(
      ms == null || (Number.isFinite(ms) && ms >= 0),
      c.id + " invalid timing",
    );
    rows.push({
      ...c,
      outcome,
      ms,
      mode: report.coverage?.mode,
      hasGaps:
        Array.isArray(report.coverage?.unavailable) &&
        report.coverage.unavailable.length > 0,
      hasLanguage: report.aiClassification?.available === true,
    });
  }
  return {
    version: expectedVersion,
    planned: cases.length,
    missing,
    complete: missing.length === 0,
    all: summary(rows),
    ...Object.fromEntries(
      providers.map((p) => [p, summary(rows.filter((r) => r.provider === p))]),
    ),
  };
}
function changes(before, after) {
  const prior = new Set(before),
    next = new Set(after);
  return {
    resolved: before.filter((id) => !next.has(id)),
    introduced: after.filter((id) => !prior.has(id)),
    persistent: before.filter((id) => next.has(id)),
  };
}
function compare(cases, baselineDir, baselineVersion, candidateDir) {
  assert(
    /^\d+\.\d+\.\d+$/.test(baselineVersion) && baselineVersion !== version,
    "Specify a distinct baseline version",
  );
  const baseline = study(cases, baselineDir, baselineVersion);
  const candidate = study(cases, candidateDir);
  assert(
    baseline.complete && candidate.complete,
    "Both runs must include every planned ID",
  );
  const paired = {};
  for (const provider of ["all", ...providers]) {
    const before = baseline[provider],
      after = candidate[provider];
    paired[provider] = {
      coverageGaps: changes(before.explicitGaps, after.explicitGaps),
    };
    for (const mode of ["warningOrQuarantine", "quarantineOnly"]) {
      paired[provider][mode] = Object.fromEntries(
        ["falseAlarms", "misses"].map((kind) => [
          kind,
          changes(before[mode][kind], after[mode][kind]),
        ]),
      );
    }
  }
  return { baseline, candidate, paired };
}
module.exports = { study, metrics, plan, compare, interval };
if (require.main === module) {
  const [cmd, dir, baselineVersion, baselineDir] = process.argv.slice(2);
  assert(
    dir && ["init", "lock", "report", "compare"].includes(cmd),
    "Expected init, lock, report or compare and a local study directory",
  );
  const file = (name) => path.join(dir, name);
  const create = (name, data) =>
    fs.writeFileSync(file(name), data, { flag: "wx", mode: 0o600 });
  if (cmd === "init") {
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(file("exports"));
    create(
      "labels.json",
      JSON.stringify(
        providers.flatMap((provider) =>
          ["legitimate", "phishing"].flatMap((label) =>
            Array.from({ length: 25 }, () => ({
              id: randomUUID().slice(0, 12),
              provider,
              label,
            })),
          ),
        ),
        null,
        2,
      ),
    );
    console.log("Edit labels.json before scanning, then lock the study.");
  } else {
    const cases = plan(
      JSON.parse(fs.readFileSync(file("labels.json"), "utf8")),
    );
    const fingerprint = hash(JSON.stringify({ version, cases }));
    if (cmd === "lock") {
      assert.equal(
        fs.readdirSync(file("exports")).length,
        0,
        "Lock labels before adding exports",
      );
      create("plan.sha256", fingerprint);
      create(
        "queue.csv",
        "id,provider\n" +
          cases
            .slice()
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((c) => c.id + "," + c.provider)
            .join("\n") +
          "\n",
      );
    } else {
      assert.equal(
        fs.readFileSync(file("plan.sha256"), "utf8"),
        fingerprint,
        "Labels or version changed after lock",
      );
      if (cmd === "compare") {
        assert(
          baselineDir,
          "Supply the baseline version and locked study directory",
        );
        const original = plan(
          JSON.parse(
            fs.readFileSync(path.join(baselineDir, "labels.json"), "utf8"),
          ),
        );
        assert.deepEqual(
          original,
          cases,
          "Both plans must have identical ordered IDs, providers and labels",
        );
        assert.equal(
          fs.readFileSync(path.join(baselineDir, "plan.sha256"), "utf8"),
          hash(JSON.stringify({ version: baselineVersion, cases: original })),
          "Baseline lock mismatch",
        );
        console.log(
          JSON.stringify(
            compare(
              cases,
              path.join(baselineDir, "exports"),
              baselineVersion,
              file("exports"),
            ),
            null,
            2,
          ),
        );
        return;
      }
      const result = study(cases, file("exports"));
      console.log(JSON.stringify(result, null, 2));
      if (!result.complete) process.exitCode = 2;
    }
  }
}
