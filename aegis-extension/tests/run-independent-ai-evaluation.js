const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createAegisAiClassifier } = require("../lib/aiPhishingClassifier");

function parseCsv(source) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  assert(!quoted, "Unclosed CSV field");
  return rows;
}

function canonicalText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function metrics(samples, threshold) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0;
  for (const sample of samples) {
    const predicted = sample.probability >= threshold;
    if (predicted && sample.label === 1) tp++;
    else if (predicted) fp++;
    else if (sample.label === 0) tn++;
    else fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return {
    threshold,
    samples: samples.length,
    truePositive: tp,
    falsePositive: fp,
    trueNegative: tn,
    falseNegative: fn,
    falsePositiveRate: fp / (tn + fp),
    falseNegativeRate: fn / (tp + fn),
    accuracy: (tp + tn) / samples.length,
    precisionPhishing: precision,
    recallPhishing: recall,
    f1Phishing:
      precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
  };
}

function rocAuc(samples) {
  const sorted = [...samples].sort((a, b) => a.probability - b.probability);
  let rank = 1,
    positiveRankSum = 0;
  for (let index = 0; index < sorted.length;) {
    let end = index + 1;
    while (
      end < sorted.length &&
      sorted[end].probability === sorted[index].probability
    )
      end++;
    const averageRank = (rank + (rank + end - index - 1)) / 2;
    for (let cursor = index; cursor < end; cursor++)
      if (sorted[cursor].label === 1) positiveRankSum += averageRank;
    rank += end - index;
    index = end;
  }
  const positives = samples.filter((item) => item.label === 1).length;
  const negatives = samples.length - positives;
  return (
    (positiveRankSum - (positives * (positives + 1)) / 2) /
    (positives * negatives)
  );
}

function evaluate(samples) {
  return {
    classDistribution: {
      safe: samples.filter((item) => item.label === 0).length,
      phishing: samples.filter((item) => item.label === 1).length,
    },
    rocAuc: rocAuc(samples),
    brierScore:
      samples.reduce(
        (sum, item) => sum + (item.probability - item.label) ** 2,
        0,
      ) / samples.length,
    operatingThresholds: {
      lowSignal: metrics(samples, 0.5),
      suspicious: metrics(samples, 0.75),
      highConfidence: metrics(samples, 0.95),
    },
  };
}

const root = path.join(__dirname, "..");
const read = (name) =>
  fs.readFileSync(path.join(root, name), "utf8").replace(/\r\n/g, "\n");
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const source = read("independent-evaluation.csv");
const rows = parseCsv(source);
assert.deepEqual(rows.shift(), ["Email Text", "Email Type"]);
assert.equal(rows.length, 2000);
const modelText = read("ai/aegis_phishing_model.json");
const model = JSON.parse(modelText);
const classifier = createAegisAiClassifier(model);
const { computeTrustScore } = require("../lib/trustScore");
const unique = new Map();
const raw = rows.map((row) => {
  assert.equal(row.length, 2);
  const [text, type] = row;
  assert(
    ["Safe Email", "Phishing Email"].includes(type),
    "Unexpected class label",
  );
  const key = canonicalText(text);
  assert(key);
  const aiClassification = classifier.classify(text);
  const textSignals = {
    contentText: text,
    dkimSpfPass: true,
    domainAgeDays: 365,
    dmarc: { published: true, policy: "reject" },
  };
  const item = {
    rules: computeTrustScore(textSignals).score,
    withLanguage: computeTrustScore({ ...textSignals, aiClassification }).score,
    label: Number(type === "Phishing Email"),
    probability: aiClassification.probability,
  };
  assert(Number.isFinite(item.probability));
  if (unique.has(key))
    assert.equal(unique.get(key).label, item.label, "Conflicting labels");
  else unique.set(key, item);
  return item;
});
assert.equal(unique.size, 100);
const result = {
  scope: "Language classifier only",
  modelSha256: sha(modelText),
  features: model.features.length,
  dataset: {
    doi: "10.5281/zenodo.13474746",
    sha256LF: sha(source),
    rows: raw.length,
    unique: unique.size,
  },
  rawRows: evaluate(raw),
  normalizedExactUniqueRows: evaluate([...unique.values()]),
};
assert.deepEqual(result.rawRows.classDistribution, {
  safe: 1000,
  phishing: 1000,
});
const percent = (n) => (100 * n).toFixed(2) + "%";
const lines = [
  "# Language evaluation",
  "",
  "Generated by tests/run-independent-ai-evaluation.js. Model SHA-256 " +
    result.modelSha256 +
    ".",
  "",
  "[External validation data](https://doi.org/10.5281/zenodo.13474746) includes repeated templates and synthetic examples. The 100 normalized texts come from the same 2,000 rows. Neither view measures the extension's final verdict. The corpus has been inspected during development and cannot serve as a fresh blind test.",
  "",
  "Scope | Threshold | Accuracy | Precision | Recall | F1 | False alarms | Misses",
  "---|---:|---:|---:|---:|---:|---:|---:",
];
for (const group of [result.rawRows, result.normalizedExactUniqueRows]) {
  const { phishing, safe } = group.classDistribution;
  for (const t of Object.values(group.operatingThresholds)) {
    lines.push(
      [
        phishing + " phishing + " + safe + " safe",
        t.threshold,
        ...[
          t.accuracy,
          t.precisionPhishing,
          t.recallPhishing,
          t.f1Phishing,
        ].map(percent),
        t.falsePositive + "/" + safe,
        t.falseNegative + "/" + phishing,
      ].join(" | "),
    );
  }
}
lines.push(
  "",
  "0.50 is informational. The language penalty starts at 0.75 and increases at 0.95. OTP suppression and other evidence affect the final score. Zero observed errors in one class do not guarantee zero future errors.",
  "",
);
lines.push(
  "## Text-only scoring diagnostic",
  "",
  "All non-text signals are held neutral with an established domain, published DNS policy and no links, attachments or OTP exemption. This isolates how language affects warnings on this corpus. It cannot estimate inbox performance.",
  "",
  "Scope | Inputs | False warnings or worse | Missed phishing at warning threshold | Quarantines",
  "---|---|---:|---:|---:",
);
result.textOnly = [];
for (const samples of [raw, [...unique.values()]]) {
  for (const input of ["rules", "withLanguage"]) {
    const outcomes = samples.map((s) => ({
      label: s.label,
      probability: s[input] < 85 ? 1 : 0,
    }));
    const { falsePositive, falseNegative } = metrics(outcomes, 1);
    const quarantines = samples.filter((s) => s[input] < 45).length;
    result.textOnly.push({
      samples: samples.length,
      input,
      falsePositive,
      falseNegative,
      quarantines,
    });
    lines.push(
      [samples.length, input, falsePositive, falseNegative, quarantines].join(
        " | ",
      ),
    );
  }
}
lines.push("");
const json =
  JSON.stringify(
    result,
    (k, v) => (typeof v === "number" ? Number(v.toFixed(10)) : v),
    2,
  ) + "\n";
for (const [name, data] of [
  ["ai/independent_evaluation_metrics.json", json],
  ["ai/INDEPENDENT_EVALUATION.md", lines.join("\n")],
]) {
  if (process.argv.includes("--write"))
    fs.writeFileSync(path.join(root, name), data);
  else
    assert.equal(
      read(name),
      data,
      "Evaluation drift in " + name + ". Investigate before refreshing.",
    );
}
console.log(lines.slice(8, 14).join("\n"));
