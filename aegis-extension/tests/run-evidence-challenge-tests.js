const assert = require("node:assert/strict");
const { assessRequestedActions } = require("../lib/actionAssurance.js");
const { buildEvidenceChallenge, AEGIS_EVIDENCE_STATES } = require("../lib/evidenceChallenge.js");

function scan(overrides = {}) {
  return {
    score: 92,
    outcome: "SAFE_INBOX",
    senderAddressUnavailable: false,
    summary: { sender: [], links: [], attachments: [] },
    stats: { linksScanned: 0, attachmentsScanned: 0 },
    aiClassification: { probabilityPercent: 12, band: "low" },
    links: [],
    attachments: [],
    ...overrides
  };
}

function evaluate(contentText, scanResult, coverage) {
  const actionAssurance = assessRequestedActions({
    contentText,
    links: scanResult.links,
    attachments: scanResult.attachments,
    scanResult,
    scanCoverage: coverage
  });
  return buildEvidenceChallenge({ scanResult, scanCoverage: coverage, actionAssurance });
}

const fullCoverage = { mode: "full", completed: ["Sender", "Content", "Links", "Attachments"], unavailable: [] };

{
  const result = scan();
  const challenge = evaluate("Thank you for attending the meeting.", result, fullCoverage);
  assert.equal(challenge.overallStatus, "NO_CHALLENGE");
  assert.equal(challenge.changesTrustScore, false);
  assert.equal(result.score, 92, "Evidence challenges must not mutate the trust score");
  assert(challenge.evidenceLedger.some(node => node.state === AEGIS_EVIDENCE_STATES.INFERRED));
}

{
  const result = scan({ messageAuthentication: { available: false, provider: "Gmail" } });
  const challenge = evaluate("Please pay this invoice to our updated bank account.", result, fullCoverage);
  assert.equal(challenge.overallStatus, "CHALLENGE_REQUIRED");
  assert(challenge.challenges.some(item => item.actionId === "PAYMENT_OR_BANK_CHANGE"));
  assert(challenge.challenges.some(item => item.unresolvedEvidence.some(evidence => evidence.id === "message_authentication")));
  assert(challenge.evidenceLedger.some(node => node.id === "message_authentication" && node.state === AEGIS_EVIDENCE_STATES.UNAVAILABLE));
}

{
  const result = scan({
    score: 18,
    outcome: "QUARANTINE",
    messageAuthentication: { available: true, provider: "Gmail" },
    links: [{ href: "https://example.invalid/login" }],
    stats: { linksScanned: 1, attachmentsScanned: 0 }
  });
  const challenge = evaluate("Log in immediately and approve access.", result, fullCoverage);
  assert.equal(challenge.overallStatus, "DO_NOT_PROCEED");
  assert(challenge.challenges.some(item => item.status === "DO_NOT_PROCEED"));
  assert(challenge.evidenceLedger.some(node => node.id === "message_authentication" && node.state === AEGIS_EVIDENCE_STATES.PROVIDER_REPORTED));
}

console.log("PASS  Phase 2 evidence provenance, missing-evidence challenges and score non-interference");
