#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { createAegisAiClassifier } = require("../lib/aiPhishingClassifier.js");
const { computeTrustScore } = require("../lib/trustScore.js");

const model = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../ai/aegis_phishing_model.json"), "utf8"));
assert.equal(model.modelType, "tfidf-logistic-regression");
const integrity=require("../ai/model_integrity.json");
assert.equal(model.features.length,integrity.baseFeatures+integrity.supplementaryFeatures);
assert.deepEqual(model.tokenizer.ngramRange,[1,3])
assert.deepEqual(model.thresholds,{low:.5,suspicious:.75,high:.95})
assert.equal(new Set(model.features.map(f=>f.term)).size,model.features.length)
for(const {term,weight,idf} of model.features){
 assert.match(term,/^[a-z0-9_]{2,}( [a-z0-9_]{2,}){0,2}$/)
 assert(Number.isFinite(weight)&&Number.isFinite(idf)&&idf>0)
}
assert(!model.evaluation,"Do not bundle unverified historical results")
const classifier = createAegisAiClassifier(model);

const credentialPhish = classifier.classify("Urgent: verify your account immediately. Click here to confirm your password or access will be suspended.");
const greeting = classifier.classify("Hi Priya, thank you for the meeting. I have attached the notes. Regards, Anil.");
assert(credentialPhish.probability >= 0.95, `expected high phishing probability, got ${credentialPhish.probability}`);
assert(greeting.probability < 0.50, `expected low greeting probability, got ${greeting.probability}`);
assert.equal(credentialPhish.localOnly, true);
assert(credentialPhish.strongestPhishingTerms.length > 0, "classifier must return explainable feature evidence");

const gmailForward = classifier.classify(
  "test 2 Explore PayPal https://paypaal.com Explore Geeks https://www.geeksforgeeks.org"
);
const outlookForward = classifier.classify(
  "Fwd: test 2\r\n---------- Forwarded message ----------\r\nFrom: Example <example@test.invalid>\r\nDate: Friday\r\nTo: User\r\nSubject: test 2\r\nExplore PayPal https://paypaal.com Explore Geeks https://www.geeksforgeeks.org"
);
assert.equal(outlookForward.inputVersion, "email-canonical-v1");
assert.equal(outlookForward.inputFingerprint, gmailForward.inputFingerprint, "provider forwarding chrome must not change the canonical AI input");
assert.equal(outlookForward.probability, gmailForward.probability, "Gmail and Outlook variants of the same wording must classify identically");

const cleanSignals = {
  dkimSpfPass: true,
  dmarc: { published: true, policy: "reject" },
  domainAgeDays: 1200,
  contentText: "",
  linkSignals: { linksScanned: 0 },
  attachmentSignals: { attachmentsScanned: 0 }
};
const highAi = { available: true, probability: 0.99, probabilityPercent: 99, band: "high", topPhishingTerms: [] };
const aiOnly = computeTrustScore({ ...cleanSignals, aiClassification: highAi });
assert.equal(aiOnly.score, 88);
assert.equal(aiOnly.outcome, "SAFE_INBOX", "AI must never quarantine or warn by itself");
const otp = computeTrustScore({ ...cleanSignals, aiClassification: highAi, isLikelyOtp: true });
assert.equal(otp.score, 100, "OTP must suppress the AI deduction");
assert(otp.summary.ai.some(item => /No score deduction/.test(item.label)));

console.log("PASS  local model shape, inference sanity and AI-only/OTP safety guardrails");
