const assert = require("node:assert/strict");
const { computeTrustScore: score } = require("../lib/trustScore");
const { analyzeAttachments } = require("../lib/attachmentAnalysis");
const { createAegisAiClassifier } = require("../lib/aiPhishingClassifier");
const model = require("../ai/aegis_phishing_model.json");
const classifier = createAegisAiClassifier(model);
const offline = {
  dkimSpfPass: null,
  domainAgeDays: null,
  contentText: "Limited time",
};
const pass = { available: true, dmarc: "pass" };
const verified = score({ ...offline, messageAuthentication: pass });
assert.equal(verified.score, 85);
assert.equal(verified.outcome, "SAFE_INBOX");
assert.equal(score(offline).score, 70);
assert.equal(
  score({ ...offline, messageAuthentication: { ...pass, available: false } })
    .score,
  70,
);
const failure = score({
  ...offline,
  messageAuthentication: { available: true, dmarc: "fail" },
});
assert(failure.score < 70);
assert(failure.summary.platform.some((f) => f.delta < 0));
for (const names of [
  ["invoice.pdf.exe"],
  ["invoice.pdf.exe", "notes.txt"],
  ["copy.exe", "copy.exe"],
]) {
  const result = score({
    attachmentSignals: analyzeAttachments(names.map((name) => ({ name }))),
  });
  assert.equal(
    result.stats.attachmentsFlagged,
    names.filter((name) => name.endsWith(".exe")).length,
  );
  assert.notEqual(result.outcome, "SAFE_INBOX");
}
for (const text of ["", "नमस्ते दुनिया", "qzzxxzzq"]) {
  const ai = classifier.classify(text);
  assert.equal(ai.available, false);
  assert.equal(ai.probability, null);
  assert.equal(
    score({ aiClassification: ai }).stats.aiProbabilityPercent,
    null,
  );
}
for (const [probability, expected] of [
  [0.7499, 100],
  [0.75, 94],
  [0.9499, 94],
  [0.95, 88],
]) {
  const aiClassification = { available: true, probability };
  assert.equal(score({ aiClassification }).score, expected);
  assert.equal(score({ aiClassification, isLikelyOtp: true }).score, 100);
}
console.log(
  "PASS  missing data, provider alignment, file counts, vocabulary abstention and language thresholds",
);

assert.doesNotMatch(score({}).verdict.title,/verified/i);
