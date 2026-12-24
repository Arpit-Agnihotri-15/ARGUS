// Only the pinned, reviewed release is loaded. No mailbox or network access.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { parseCsv, canonicalText } = require("./evaluation-csv");
const baseline = "3d117f0ef419516a0e2c07f81abc808c86cc06ee";
const root = path.join(__dirname, "..");
const published = "7e7923c0d4470708181810cfe65a8892a96d06c6";
function source(file, commit = baseline) {
  return execFileSync("git", ["show", commit + ":aegis-extension/" + file], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 4000000,
  });
}
function released(file, commit = baseline) {
  const mod = { exports: {} };
  require("node:vm").runInNewContext(
    source(file, commit),
    { module: mod },
    { timeout: 3000 },
  );
  return mod.exports;
}
const oldAI = released("lib/aiPhishingClassifier.js").createAegisAiClassifier(
  JSON.parse(source("ai/aegis_phishing_model.json")),
);
const newAI = require("../lib/aiPhishingClassifier").createAegisAiClassifier(
  require("../ai/aegis_phishing_model.json"),
);
const oldScore = released("lib/trustScore.js").computeTrustScore;
const publishedScore = released(
  "lib/trustScore.js",
  published,
).computeTrustScore;
const publishedAI = released(
  "lib/aiPhishingClassifier.js",
  published,
).createAegisAiClassifier(
  JSON.parse(source("ai/aegis_phishing_model.json", published)),
);
const newScore = require("../lib/trustScore").computeTrustScore;
const rows = parseCsv(
  fs
    .readFileSync(path.join(root, "independent-evaluation.csv"), "utf8")
    .replace(/\r\n/g, "\n"),
);
assert.deepEqual(rows.shift(), ["Email Text", "Email Type"]);
const data = new Map();
for (const [text, label] of rows) {
  assert(["Safe Email", "Phishing Email"].includes(label));
  const key = canonicalText(text);
  if (data.has(key)) {
    assert.equal(data.get(key).label, label);
    continue;
  }
  data.set(key, {
    text,
    label,
    old: oldAI.classify(text),
    previous: publishedAI.classify(text),
    current: newAI.classify(text),
  });
}
assert.equal(data.size, 100);
const outage = { domainAgeDays: null, dkimSpfPass: null, dmarc: null };
const scenarios = {
  normal: {
    domainAgeDays: 365,
    dkimSpfPass: true,
    dmarc: { published: true, policy: "reject" },
  },
  outage,
  alignedOutage: {
    ...outage,
    messageAuthentication: { available: true, dmarc: "pass" },
  },
  failedOutage: {
    ...outage,
    messageAuthentication: { available: true, dmarc: "fail" },
  },
};
const results = [];
for (const [scenario, signals] of Object.entries(scenarios)) {
  const pairs = Array.from(data.values(), (r) => {
    const base = { ...signals, contentText: r.text };
    return {
      positive: r.label === "Phishing Email",
      before: oldScore({ ...base, aiClassification: r.old }).score,
      previous: publishedScore({ ...base, aiClassification: r.previous }).score,
      after: newScore({ ...base, aiClassification: r.current }).score,
    };
  });
  for (const threshold of [85, 45]) {
    const stats = {
      scenario,
      threshold,
      oldFP: 0,
      newFP: 0,
      oldFN: 0,
      newFN: 0,
      v1434FP: 0,
      v1434FN: 0,
      recoveredVs1434: 0,
      regressedVs1434: 0,
      resolved: 0,
      introduced: 0,
    };
    for (const { positive, before, previous, after } of pairs) {
      const prior = before < threshold,
        current = after < threshold;
      const priorRelease = previous < threshold;
      stats.v1434FP += Number(!positive && priorRelease);
      stats.v1434FN += Number(positive && !priorRelease);
      stats.recoveredVs1434 += Number(
        priorRelease !== positive && current === positive,
      );
      stats.regressedVs1434 += Number(
        priorRelease === positive && current !== positive,
      );
      stats.oldFP += Number(!positive && prior);
      stats.newFP += Number(!positive && current);
      stats.oldFN += Number(positive && !prior);
      stats.newFN += Number(positive && !current);
      stats.resolved += Number(prior !== positive && current === positive);
      stats.introduced += Number(prior === positive && current !== positive);
    }
    assert.equal(
      stats.regressedVs1434,
      0,
      "Review newly incorrect decisions before updating snapshots",
    );
    results.push(stats);
  }
}
console.table(results);
const report =
  JSON.stringify(
    {
      baseline,
      published,
      candidate: require("../manifest.json").version,
      scope:
        "100 distinct templates, simulated metadata, no provider integration",
      results,
    },
    null,
    2,
  ) + "\n";
const target = path.join(root, "ai", "paired-scoring.json");
if (process.argv.includes("--write")) fs.writeFileSync(target, report);
else
  assert.equal(
    fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n"),
    report,
    "Investigate changes in paired outcomes",
  );
