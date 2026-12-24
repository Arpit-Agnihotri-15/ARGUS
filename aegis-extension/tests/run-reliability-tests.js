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

assert.doesNotMatch(score({}).verdict.title, /verified/i);

// Missing lookups are not proof of fraud. Ask for review only when there is
// a separate strong signal, and never upgrade an existing warning to quarantine.
const unavailable = {
  domainAgeDays: null,
  dkimSpfPass: null,
  dmarc: null,
  messageAuthentication: pass,
};
const high = { available: true, probability: 0.97, band: "high" };
const review = score({ ...unavailable, aiClassification: high });
assert.equal(review.outcome, "WARNING_BANNER");
assert.equal(review.score, 84);
assert.equal(review.stats.messageDmarcStatus, "pass");
assert.equal(review.summary.sender.length, 0);
assert.equal(
  review.breakdown.reduce((n, f) => n + (f.delta ?? 0), 100),
  review.score,
);
assert.match(review.verdict.message, /domain/i);
for (const overrides of [
  { isLikelyOtp: true },
  { isKnownContact: true },
  { provisional: true },
  { domainAgeDays: 0, isKnownContact: true },
  { dkimSpfPass: true },
  { domainAgeDays: 500 },
  { aiClassification: { ...high, available: false } },
  { aiClassification: { ...high, probability: 0.94, band: "suspicious" } },
]) {
  assert.equal(
    score({ ...unavailable, aiClassification: high, ...overrides }).outcome,
    "SAFE_INBOX",
  );
}
assert.equal(
  score({
    ...unavailable,
    aiClassification: high,
    attachmentSignals: analyzeAttachments([{ name: "report.pdf.exe" }]),
  }).outcome,
  "QUARANTINE",
);
console.log(
  "PASS  high wording risk under incomplete coverage, with OTP and partial-lookup controls",
);

// Controlled legitimate examples, intentionally outside the evaluation CSV.
for (const contentText of [
  "We updated our privacy policy. No action is needed.",
  "A new sign-in was detected on your account. You can review this event in account settings.",
  "Your password was changed successfully. If you made this change you can ignore this email.",
  "The invoice for this month is available in the billing portal.",
  "Your application was received. We will contact you next week.",
  "Your order has shipped. Delivery is expected on Friday.",
  "Your subscription has been renewed. Your receipt is attached.",
  "The meeting has been moved to next week.",
  "Your verification code is 123456. Do not share it with anyone.",
  "Please review the quarterly financial report before the meeting.",
  "Your bank statement is available in the mobile app.",
  "Your security settings were updated. No action required.",
]) {
  const r = score({
    ...unavailable,
    contentText,
    aiClassification: classifier.classify(contentText),
  });
  assert.equal(r.outcome, "SAFE_INBOX", contentText);
}
console.log(
  "PASS  12 benign notification controls under simulated lookup loss",
);
