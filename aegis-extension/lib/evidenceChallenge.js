/**
 * A.E.G.I.S. Evidence Challenge Engine (Phase 2 alpha).
 *
 * This module classifies the provenance of existing scan evidence and turns
 * unresolved Proof-of-Action requirements into deterministic verification
 * challenges. It never changes the trust score and never treats a completed
 * email-authentication check as authorization for a business action.
 */
const AEGIS_EVIDENCE_STATES = Object.freeze({
  OBSERVED: "OBSERVED",
  PROVIDER_REPORTED: "PROVIDER_REPORTED",
  INFERRED: "INFERRED",
  UNTRUSTED: "UNTRUSTED",
  UNAVAILABLE: "UNAVAILABLE"
});

function boundedText(value, limit = 240) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f]/g, " ")
    .trim()
    .slice(0, limit);
}

function evidenceNode(id, label, state, source, detail) {
  return {
    id: boundedText(id, 80),
    label: boundedText(label, 120),
    state,
    source: boundedText(source, 120),
    detail: boundedText(detail, 320)
  };
}

function buildEvidenceLedger(scanResult, scanCoverage) {
  const nodes = [];
  const senderUnavailable = scanResult?.senderAddressUnavailable === true;
  const providerAuth = scanResult?.messageAuthentication;
  const stats = scanResult?.stats || {};
  const linkCount = Array.isArray(scanResult?.links) ? scanResult.links.length : Number(stats.linksScanned || 0);
  const attachmentCount = Array.isArray(scanResult?.attachments) ? scanResult.attachments.length : Number(stats.attachmentsScanned || 0);

  nodes.push(evidenceNode(
    "sender_identity",
    "Sender identity shown by the mail interface",
    senderUnavailable ? AEGIS_EVIDENCE_STATES.UNAVAILABLE : AEGIS_EVIDENCE_STATES.OBSERVED,
    "Gmail/Outlook reading pane",
    senderUnavailable
      ? "The current mail layout did not expose a reusable sender address."
      : "The displayed sender address was available for local identity checks; display alone is not proof of control."
  ));

  nodes.push(evidenceNode(
    "message_authentication",
    "Per-message SPF/DKIM/DMARC result",
    providerAuth?.available ? AEGIS_EVIDENCE_STATES.PROVIDER_REPORTED : AEGIS_EVIDENCE_STATES.UNAVAILABLE,
    providerAuth?.available ? (providerAuth.provider || providerAuth.source || "Mail provider metadata") : "Optional provider metadata",
    providerAuth?.available
      ? "Delivery-time authentication results were attributed to the connected mail provider."
      : "Per-message authentication was not available; DNS policy publication is not a substitute."
  ));

  nodes.push(evidenceNode(
    "domain_posture",
    "Sender-domain public posture",
    senderUnavailable ? AEGIS_EVIDENCE_STATES.UNAVAILABLE : AEGIS_EVIDENCE_STATES.OBSERVED,
    "DNS-over-HTTPS and RDAP",
    senderUnavailable
      ? "No sender domain was available for public-record checks."
      : "Current public DNS/registration facts were queried; they do not prove who authored the message."
  ));

  nodes.push(evidenceNode(
    "visible_destinations",
    "Visible link destinations",
    linkCount > 0 ? AEGIS_EVIDENCE_STATES.OBSERVED : AEGIS_EVIDENCE_STATES.UNAVAILABLE,
    "Rendered email content",
    linkCount > 0 ? `${linkCount} visible destination(s) were inspected locally.` : "No visible destination was available to inspect."
  ));

  nodes.push(evidenceNode(
    "attachment_names",
    "Attachment filename evidence",
    attachmentCount > 0 ? AEGIS_EVIDENCE_STATES.OBSERVED : AEGIS_EVIDENCE_STATES.UNAVAILABLE,
    "Rendered email content",
    attachmentCount > 0
      ? `${attachmentCount} attachment filename(s) were inspected; file contents were not malware-scanned.`
      : "No attachment filename was available to inspect."
  ));

  if (scanResult?.aiClassification) {
    nodes.push(evidenceNode(
      "language_model",
      "Local phishing-language estimate",
      AEGIS_EVIDENCE_STATES.INFERRED,
      "Packaged TF-IDF + Logistic Regression model",
      "This is a bounded linguistic inference, not sender authentication or proof of malicious intent."
    ));
  }

  nodes.push(evidenceNode(
    "trust_score",
    "Composite trust score",
    AEGIS_EVIDENCE_STATES.INFERRED,
    "A.E.G.I.S. deterministic scoring policy",
    `The ${Number.isFinite(Number(scanResult?.score)) ? Number(scanResult.score) : "unavailable"}/100 result is derived from available evidence and is not a guarantee of safety.`
  ));

  for (const [index, item] of (scanCoverage?.unavailable || []).slice(0, 12).entries()) {
    nodes.push(evidenceNode(
      `coverage_gap_${index + 1}`,
      item,
      AEGIS_EVIDENCE_STATES.UNAVAILABLE,
      "Scan coverage",
      "This evidence was not available in the current provider/layout mode."
    ));
  }

  return nodes;
}

function challengeForAction(action) {
  const missing = (action.requirements || []).filter(item => item.state !== "SATISFIED");
  if (action.decision === "ALLOWED" && missing.length === 0) return null;

  const status = action.decision === "BLOCKED"
    ? "DO_NOT_PROCEED"
    : action.decision === "UNKNOWN"
      ? "EVIDENCE_MISSING"
      : "VERIFY_OUT_OF_BAND";

  return {
    id: `challenge_${boundedText(action.id, 60).toLowerCase()}`,
    actionId: boundedText(action.id, 80),
    actionLabel: boundedText(action.label, 140),
    impact: boundedText(action.impact, 30),
    status,
    reason: boundedText(action.reason, 320),
    unresolvedEvidence: missing.slice(0, 8).map(item => ({
      id: boundedText(item.id, 80),
      label: boundedText(item.label, 140),
      state: boundedText(item.state, 30),
      detail: boundedText(item.detail, 320)
    })),
    safeVerificationSteps: (action.verificationSteps || []).slice(0, 5).map(step => boundedText(step, 320))
  };
}

function buildEvidenceChallenge({ scanResult = {}, scanCoverage = {}, actionAssurance = {} } = {}) {
  const ledger = buildEvidenceLedger(scanResult, scanCoverage);
  const challenges = (actionAssurance.actions || []).map(challengeForAction).filter(Boolean);
  const stateCounts = Object.values(AEGIS_EVIDENCE_STATES).reduce((counts, state) => {
    counts[state] = ledger.filter(node => node.state === state).length;
    return counts;
  }, {});
  const unresolvedCount = challenges.reduce((total, challenge) => total + challenge.unresolvedEvidence.length, 0);
  const overallStatus = challenges.some(item => item.status === "DO_NOT_PROCEED")
    ? "DO_NOT_PROCEED"
    : challenges.length
      ? "CHALLENGE_REQUIRED"
      : "NO_CHALLENGE";

  return {
    schema: "aegis.evidence-challenge",
    schemaVersion: "1.0-alpha",
    overallStatus,
    generatedFromExistingEvidence: true,
    changesTrustScore: false,
    evidenceSummary: {
      total: ledger.length,
      stateCounts,
      unresolvedCount
    },
    evidenceLedger: ledger,
    challenges,
    limitations: [
      "A challenge is guidance, not proof that a person or organization authorized an action.",
      "A.E.G.I.S. does not contact the sender or complete out-of-band verification automatically.",
      "Human attribution is not supported."
    ]
  };
}

if (typeof module !== "undefined") {
  module.exports = { buildEvidenceChallenge, AEGIS_EVIDENCE_STATES };
}
