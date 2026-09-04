/**
 * A.E.G.I.S. Proof-of-Action MVP.
 *
 * This module never changes the trust score. It converts existing scan
 * evidence into action-specific guidance and explicitly refuses to treat
 * authentication as authorization for high-impact requests.
 */
const AEGIS_ACTION_DECISIONS = Object.freeze({
  ALLOWED: "ALLOWED",
  VERIFY_FIRST: "VERIFY_FIRST",
  BLOCKED: "BLOCKED",
  UNKNOWN: "UNKNOWN"
});

const AEGIS_ACTION_PATTERNS = Object.freeze({
  CREDENTIAL_OR_AUTH: [
    /\b(sign[ -]?in|log[ -]?in|password|passcode|security code|verification code|one[ -]?time code|otp|mfa|2fa)\b/i,
    /\b(verify|unlock|restore|confirm)\b.{0,35}\b(account|identity|access|login)\b/i,
    /\b(authori[sz]e|approve)\b.{0,25}\b(app|device|oauth|access request)\b/i
  ],
  PAYMENT_OR_BANK_CHANGE: [
    /\b(wire|bank transfer|payment|invoice|beneficiary|upi|swift|iban)\b/i,
    /\b(bank|account|payment)\b.{0,35}\b(details?|number|changed?|update|replace)\b/i,
    /\b(send|transfer|remit|pay)\b.{0,25}\b(money|funds?|amount|invoice)\b/i
  ],
  SENSITIVE_DATA_SHARE: [
    /\b(aadhaar|aadhar|pan card|passport|social security|ssn|tax id|medical record)\b/i,
    /\b(upload|send|share|provide|submit)\b.{0,35}\b(document|identity|confidential|sensitive|personal|financial)\b/i,
    /\b(confidential|sensitive)\b.{0,25}\b(data|information|file|record)\b/i
  ]
});

function aegisActionPatternMatched(text, patterns) {
  return patterns.some(pattern => pattern.test(text));
}

function aegisRequirement(id, label, state, detail) {
  return { id, label, state, detail };
}

function aegisTechnicalRisk(scanResult) {
  const summary = scanResult?.summary || {};
  return {
    high: scanResult?.outcome === "QUARANTINE",
    warning: scanResult?.outcome === "WARNING_BANNER",
    sender: (summary.sender || []).some(item => Number(item?.delta) < 0),
    links: (summary.links || []).some(item => Number(item?.delta) < 0 || item?.delta === null),
    attachments: (summary.attachments || []).some(item => Number(item?.delta) < 0 || item?.delta === null)
  };
}

function aegisBuildRequirements(actionId, scanResult, scanCoverage, links, attachments) {
  const senderKnown = !scanResult?.senderAddressUnavailable;
  const messageAuth = scanResult?.messageAuthentication;
  const linkCount = links.length;
  const requirements = [
    aegisRequirement(
      "sender_identity",
      "Sender identity available",
      senderKnown ? "SATISFIED" : "UNAVAILABLE",
      senderKnown ? "A sender address was available for identity checks." : "The mail interface did not expose a reusable sender address."
    ),
    aegisRequirement(
      "scan_coverage",
      "Required local checks completed",
      (scanCoverage?.unavailable || []).length === 0 ? "SATISFIED" : "PARTIAL",
      `${(scanCoverage?.completed || []).length} completed; ${(scanCoverage?.unavailable || []).length} unavailable.`
    )
  ];

  if (actionId === "CREDENTIAL_OR_AUTH" || actionId === "LINK_NAVIGATION") {
    requirements.push(aegisRequirement(
      "destination_inspection",
      "Requested destination inspected",
      linkCount > 0 ? "SATISFIED" : "UNAVAILABLE",
      linkCount > 0 ? `${linkCount} visible link destination(s) inspected.` : "No destination was available to inspect."
    ));
  }
  if (actionId === "ATTACHMENT_OPEN") {
    requirements.push(aegisRequirement(
      "attachment_filename",
      "Attachment filename inspected",
      attachments.length > 0 ? "SATISFIED" : "UNAVAILABLE",
      attachments.length > 0 ? `${attachments.length} attachment filename(s) inspected.` : "No attachment filename was available."
    ));
  }
  if (["CREDENTIAL_OR_AUTH", "PAYMENT_OR_BANK_CHANGE", "SENSITIVE_DATA_SHARE"].includes(actionId)) {
    requirements.push(aegisRequirement(
      "message_authentication",
      "Provider-reported message authentication",
      messageAuth?.available ? "SATISFIED" : "UNAVAILABLE",
      messageAuth?.available
        ? "Provider-attributable SPF/DKIM/DMARC results were available."
        : "Message-level authentication was not available; DNS posture is not a substitute."
    ));
    requirements.push(aegisRequirement(
      "independent_verification",
      "Independent authorization",
      "REQUIRED",
      "A separate trusted channel must confirm this high-impact request."
    ));
  }
  return requirements;
}

function aegisVerificationSteps(actionId) {
  const steps = {
    CREDENTIAL_OR_AUTH: [
      "Open the service from a saved bookmark or type its official address yourself.",
      "Do not enter a password, OTP, recovery code or approve an unexpected sign-in from the email link."
    ],
    PAYMENT_OR_BANK_CHANGE: [
      "Confirm the request using a previously known phone number or approved finance workflow.",
      "Do not use contact details supplied only inside this message."
    ],
    SENSITIVE_DATA_SHARE: [
      "Confirm the recipient and purpose through an established channel.",
      "Use the organization's approved secure transfer method instead of replying with sensitive data."
    ],
    LINK_NAVIGATION: [
      "Review the real destination shown by Protected Click before continuing.",
      "If the destination is unfamiliar, open the organization through a trusted bookmark instead."
    ],
    ATTACHMENT_OPEN: [
      "Confirm that the sender intended to send this exact file.",
      "Do not enable macros or run executable content."
    ],
    READ_ONLY: ["No requested high-impact action was detected. Continue to review the message normally."]
  };
  return steps[actionId] || steps.READ_ONLY;
}

function aegisDecisionForAction(actionId, requirements, risk) {
  if (risk.high) return AEGIS_ACTION_DECISIONS.BLOCKED;
  const missingTechnicalEvidence = requirements.some(item => item.state === "UNAVAILABLE" || item.state === "PARTIAL");
  if (["CREDENTIAL_OR_AUTH", "PAYMENT_OR_BANK_CHANGE", "SENSITIVE_DATA_SHARE"].includes(actionId)) {
    if (missingTechnicalEvidence) return AEGIS_ACTION_DECISIONS.UNKNOWN;
    return AEGIS_ACTION_DECISIONS.VERIFY_FIRST;
  }
  if (risk.warning) return AEGIS_ACTION_DECISIONS.VERIFY_FIRST;
  if (missingTechnicalEvidence) return AEGIS_ACTION_DECISIONS.UNKNOWN;
  return AEGIS_ACTION_DECISIONS.ALLOWED;
}

function aegisActionReason(decision, actionId) {
  if (decision === "BLOCKED") return "Strong technical risk evidence was detected. Do not perform this action.";
  if (decision === "UNKNOWN") return "Required evidence is unavailable, so A.E.G.I.S. cannot justify proceeding.";
  if (decision === "VERIFY_FIRST") {
    return ["CREDENTIAL_OR_AUTH", "PAYMENT_OR_BANK_CHANGE", "SENSITIVE_DATA_SHARE"].includes(actionId)
      ? "Email authentication cannot prove that this specific high-impact request was authorized. Verify independently."
      : "Some evidence requires caution. Verify the request before proceeding.";
  }
  return "The available evidence does not show a reason to stop this limited action.";
}

function assessRequestedActions({ contentText = "", links = [], attachments = [], scanResult = {}, scanCoverage = {} } = {}) {
  const boundedText = String(contentText || "").slice(0, 12000);
  const safeLinks = Array.isArray(links) ? links.slice(0, 25) : [];
  const safeAttachments = Array.isArray(attachments) ? attachments.slice(0, 25) : [];
  const detected = [];

  for (const [id, patterns] of Object.entries(AEGIS_ACTION_PATTERNS)) {
    if (aegisActionPatternMatched(boundedText, patterns)) detected.push(id);
  }
  if (safeLinks.length > 0 && !detected.includes("CREDENTIAL_OR_AUTH")) detected.push("LINK_NAVIGATION");
  if (safeAttachments.length > 0) detected.push("ATTACHMENT_OPEN");
  if (detected.length === 0) detected.push("READ_ONLY");

  const labels = {
    CREDENTIAL_OR_AUTH: "Enter credentials or approve access",
    PAYMENT_OR_BANK_CHANGE: "Make a payment or change bank details",
    SENSITIVE_DATA_SHARE: "Share sensitive information",
    LINK_NAVIGATION: "Open a link",
    ATTACHMENT_OPEN: "Open an attachment",
    READ_ONLY: "Read this message"
  };
  const impacts = {
    CREDENTIAL_OR_AUTH: "critical",
    PAYMENT_OR_BANK_CHANGE: "critical",
    SENSITIVE_DATA_SHARE: "critical",
    LINK_NAVIGATION: "medium",
    ATTACHMENT_OPEN: "high",
    READ_ONLY: "low"
  };
  const risk = aegisTechnicalRisk(scanResult);
  const actions = detected.map(id => {
    const requirements = aegisBuildRequirements(id, scanResult, scanCoverage, safeLinks, safeAttachments);
    const decision = aegisDecisionForAction(id, requirements, risk);
    const satisfied = requirements.filter(item => item.state === "SATISFIED").length;
    const assessable = requirements.filter(item => item.state !== "REQUIRED").length;
    return {
      id,
      label: labels[id],
      impact: impacts[id],
      decision,
      evidenceCoveragePercent: assessable ? Math.round((satisfied / assessable) * 100) : 0,
      reason: aegisActionReason(decision, id),
      requirements,
      verificationSteps: aegisVerificationSteps(id)
    };
  });

  const order = { BLOCKED: 4, UNKNOWN: 3, VERIFY_FIRST: 2, ALLOWED: 1 };
  const summaryDecision = actions.reduce((worst, action) => order[action.decision] > order[worst] ? action.decision : worst, "ALLOWED");
  const requiredStates = actions.flatMap(action => action.requirements).filter(item => item.state !== "REQUIRED");
  const satisfiedCount = requiredStates.filter(item => item.state === "SATISFIED").length;

  return {
    schemaVersion: "1.0",
    summaryDecision,
    detectedActionCount: actions.length,
    coverage: {
      percent: requiredStates.length ? Math.round((satisfiedCount / requiredStates.length) * 100) : 0,
      satisfied: satisfiedCount,
      evaluated: requiredStates.length,
      limitations: Array.from(new Set(requiredStates.filter(item => item.state !== "SATISFIED").map(item => item.detail)))
    },
    actions,
    limitation: "A.E.G.I.S. evaluates available technical evidence. It cannot prove human intent or authorize a high-impact business action."
  };
}

if (typeof module !== "undefined") {
  module.exports = { assessRequestedActions, AEGIS_ACTION_DECISIONS, AEGIS_ACTION_PATTERNS };
}
