// Worker-only outbound schemas. Never copy a whole scan, label or chat turn.
// New fields stay private until deliberately listed and tested here.
const AegisSharing = (() => {
  const categories = ["sender", "content", "ai", "links", "attachments", "platform"];
  const decisions = ["BLOCKED", "VERIFY_FIRST", "UNKNOWN", "ALLOWED"];
  const actions = ["CREDENTIAL_OR_AUTH", "PAYMENT_OR_BANK_CHANGE", "SENSITIVE_DATA_SHARE",
    "ATTACHMENT_OPEN", "LINK_NAVIGATION", "READ_ONLY"];
  const modes = ["trusted-message", "partial", "trusted", "verified", "full"];
  const outcomes = ["SAFE_INBOX", "WARNING_BANNER", "QUARANTINE"];
  const authValues = ["pass", "fail", "softfail", "neutral", "none", "temperror", "permerror", "unknown"];
  const pick = (value, choices) => choices.includes(value) ? value : null;
  const score = n => Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  const list = value => Array.isArray(value) ? value : [];

  function assistant(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    return {
      score: score(input.score),
      outcome: pick(input.outcome, outcomes),
      coverageMode: pick(input.coverageMode, modes),
      actionDecisions: list(input.actionDecisions).slice(0, 6)
        .filter(item => actions.includes(item?.action) && decisions.includes(item.decision))
        .map(({ action, decision }) => ({ action, decision })),
      riskLabels: categories.filter(key => list(input.riskLabels).includes(key))
    };
  }

  function dashboard(scan) {
    if (!scan || score(scan.score) == null || !outcomes.includes(scan.outcome)) return null;
    // Only extension-generated UUIDs are suitable for deduplicating snapshots.
    if (typeof scan.scanId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scan.scanId)) return null;
    const auth = scan.messageAuthentication;
    const coverage = scan.scanCoverage;
    const summary = {};
    for (const category of categories) {
      summary[category] = list(scan.summary?.[category]).filter(item =>
        Number.isFinite(item?.delta) && item.delta >= -100 && item.delta <= 0
      ).slice(0, 32).map(({ delta }) => ({ label: category + " adjustment", delta }));
    }
    return {
      scanId: scan.scanId,
      engineVersion: chrome.runtime.getManifest().version,
      mailProvider: pick(scan.mailProvider, ["gmail", "outlook"]),
      sender: "Private sender",
      subject: "Scan summary",
      score: scan.score,
      outcome: scan.outcome,
      summary,
      scanCoverage: { mode: pick(coverage?.mode, modes), retryDomainChecks: coverage?.retryDomainChecks === true },
      stats: { domainReviewRequired: scan.stats?.domainReviewRequired === true },
      messageAuthentication: auth?.available === true ? {
        available: true, provider: pick(auth.provider, ["Gmail", "Outlook", "Outlook Web"]),
        spf: pick(auth.spf, authValues), dkim: pick(auth.dkim, authValues), dmarc: pick(auth.dmarc, authValues)
      } : { available: false },
      actionAssurance: { summaryDecision: pick(scan.actionAssurance?.summaryDecision, decisions) }
    };
  }
  return { assistant, dashboard };
})();
