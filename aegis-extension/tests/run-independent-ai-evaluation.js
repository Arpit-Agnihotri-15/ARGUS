const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createAegisAiClassifier } = require("../lib/aiPhishingClassifier");

function parseCsv(source) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += char;
  }
  if (field.length || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  return rows;
}

function canonicalText(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function metrics(samples, threshold) {
  let tp = 0, tn = 0, fp = 0, fn = 0;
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
    threshold, samples: samples.length, truePositive: tp, falsePositive: fp,
    trueNegative: tn, falseNegative: fn,
    accuracy: (tp + tn) / samples.length,
    precisionPhishing: precision,
    recallPhishing: recall,
    f1Phishing: precision + recall ? 2 * precision * recall / (precision + recall) : 0
  };
}

function rocAuc(samples) {
  const sorted = [...samples].sort((a, b) => a.probability - b.probability);
  let rank = 1, positiveRankSum = 0;
  for (let index = 0; index < sorted.length;) {
    let end = index + 1;
    while (end < sorted.length && sorted[end].probability === sorted[index].probability) end++;
    const averageRank = (rank + (rank + end - index - 1)) / 2;
    for (let cursor = index; cursor < end; cursor++) if (sorted[cursor].label === 1) positiveRankSum += averageRank;
    rank += end - index;
    index = end;
  }
  const positives = samples.filter(item => item.label === 1).length;
  const negatives = samples.length - positives;
  return (positiveRankSum - positives * (positives + 1) / 2) / (positives * negatives);
}

function evaluate(samples) {
  return {
    classDistribution: {
      safe: samples.filter(item => item.label === 0).length,
      phishing: samples.filter(item => item.label === 1).length
    },
    rocAuc: rocAuc(samples),
    brierScore: samples.reduce((sum, item) => sum + (item.probability - item.label) ** 2, 0) / samples.length,
    operatingThresholds: {
      lowSignal: metrics(samples, 0.50),
      suspicious: metrics(samples, 0.75),
      highConfidence: metrics(samples, 0.95)
    }
  };
}

const datasetPath = path.resolve(process.argv[2] || "independent-evaluation.csv");
assert(fs.existsSync(datasetPath), `Dataset not found: ${datasetPath}`);
const source = fs.readFileSync(datasetPath, "utf8");
const rows = parseCsv(source);
assert.deepEqual(rows[0], ["Email Text", "Email Type"]);

const model = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../ai/aegis_phishing_model.json"), "utf8"));
const classifier = createAegisAiClassifier(model);
const rawSamples = rows.slice(1).filter(row => row.length >= 2).map(([text, type]) => ({
  text,
  label: type.trim() === "Phishing Email" ? 1 : 0,
  probability: classifier.classify(text).probability
}));
assert.equal(rawSamples.length, 2000, "Expected the published 2,000-row validation set");

const uniqueByText = new Map();
for (const sample of rawSamples) {
  const key = canonicalText(sample.text);
  const previous = uniqueByText.get(key);
  assert(!previous || previous.label === sample.label, "Conflicting labels found for identical normalized text");
  if (!previous) uniqueByText.set(key, sample);
}
const uniqueSamples = [...uniqueByText.values()];

const result = {
  evaluationType: "external validation; packaged A.E.G.I.S. model used unchanged",
  dataset: {
    name: "Phishing validation emails dataset",
    doi: "10.5281/zenodo.13474746",
    published: "2024-08-29",
    downloadedFile: path.basename(datasetPath),
    md5: crypto.createHash("md5").update(source).digest("hex"),
    originalRows: rawSamples.length,
    normalizedExactUniqueRows: uniqueSamples.length,
    warning: "The corpus contains repeated short templates and a mixture of real-world and artificially generated examples. Results are external-dataset evidence, not production accuracy."
  },
  rawRows: evaluate(rawSamples),
  normalizedExactUniqueRows: evaluate(uniqueSamples)
};

const outputPath = path.resolve(__dirname, "../ai/independent_evaluation_metrics.json");
fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
console.log(`\nSaved ${outputPath}`);
