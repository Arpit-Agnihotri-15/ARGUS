#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { assessRequestedActions } = require("../lib/actionAssurance.js");

function cleanResult(overrides = {}) {
  return {
    outcome: "SAFE_INBOX",
    senderAddressUnavailable: false,
    messageAuthentication: { available: true, spf: "pass", dkim: "pass", dmarc: "pass" },
    summary: { sender: [], content: [], links: [], attachments: [], platform: [] },
    ...overrides
  };
}

const fullCoverage = { completed: ["Sender identity", "Content", "Links", "Attachments"], unavailable: [] };

{
  const result = assessRequestedActions({
    contentText: "Please transfer the invoice payment to our changed bank account details.",
    scanResult: cleanResult(),
    scanCoverage: fullCoverage
  });
  const action = result.actions.find(item => item.id === "PAYMENT_OR_BANK_CHANGE");
  assert(action, "Payment-change action should be detected");
  assert.equal(action.decision, "VERIFY_FIRST", "Authenticated payment changes still require independent authorization");
  assert(action.requirements.some(item => item.id === "independent_verification" && item.state === "REQUIRED"));
}

{
  const result = assessRequestedActions({
    contentText: "Sign in now and confirm your password.",
    links: [{ href: "https://example.invalid/login", text: "Sign in" }],
    scanResult: cleanResult({
      outcome: "QUARANTINE",
      summary: { sender: [], content: [], links: [{ label: "Suspicious destination", delta: -45 }], attachments: [], platform: [] }
    }),
    scanCoverage: fullCoverage
  });
  assert.equal(result.actions.find(item => item.id === "CREDENTIAL_OR_AUTH").decision, "BLOCKED");
  assert.equal(result.summaryDecision, "BLOCKED");
}

{
  const result = assessRequestedActions({
    contentText: "Please upload your passport for verification.",
    scanResult: cleanResult({ senderAddressUnavailable: true, messageAuthentication: { available: false } }),
    scanCoverage: { completed: ["Content"], unavailable: ["Sender identity", "Authentication"] }
  });
  const action = result.actions.find(item => item.id === "SENSITIVE_DATA_SHARE");
  assert.equal(action.decision, "UNKNOWN", "Missing essential evidence must produce an explicit Unknown state");
  assert(action.evidenceCoveragePercent < 100);
}

{
  const result = assessRequestedActions({
    contentText: "Here are the meeting notes for tomorrow.",
    scanResult: cleanResult(),
    scanCoverage: fullCoverage
  });
  assert.equal(result.actions[0].id, "READ_ONLY");
  assert.equal(result.actions[0].decision, "ALLOWED");
}

console.log("PASS  Proof-of-Action detection, minimum-evidence policy, abstention and authentication/authorization separation");
