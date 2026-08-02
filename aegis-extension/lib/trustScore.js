/**
 * Cumulative Trust Score Engine
 * Weights match the pitch deck exactly, so the live demo panel and the
 * slide deck never contradict each other in front of judges.
 */
const SCORE_WEIGHTS = {
  KNOWN_CONTACT: 100,     // Membrane 0 bypass
  DKIM_SPF_FAIL: -50,     // Membrane 1
  TYPOSQUAT_MATCH: -40,   // Membrane 2 (only applied above a similarity threshold)
  DOMAIN_AGE_UNDER_30D: -30, // Membrane 3
  BASE_SCORE: 60          // neutral starting point for an unknown-but-unflagged sender
};

const TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82; // tune against your test set in Phase 3
const ESTABLISHED_DOMAIN_AGE_DAYS = 365; // Issue #7 fix: domains older than ~1 year are treated as established

/**
 * signals = {
 *   isKnownContact: boolean,
 *   dkimSpfPass: boolean | null,   // null = check failed/unavailable, treat as neutral
 *   typosquat: { brand, score },   // from checkTyposquat()
 *   domainAgeDays: number | null   // null = RDAP lookup unavailable
 * }
 */
function computeTrustScore(signals) {
  const breakdown = [];

  if (signals.isKnownContact) {
    return {
      score: 100,
      outcome: "SAFE_INBOX",
      breakdown: [{ label: "Known contact (Membrane 0 bypass)", delta: 100 }]
    };
  }

  // Issue #7 fix: first-time sender from an authenticated, long-established domain
  // (e.g. a genuine OTP from google.com) should never be treated the same as an
  // unknown, unverified sender — fast-pass it instead of leaving it at a neutral score.
  const isEstablishedAndAuthenticated =
    signals.dkimSpfPass === true &&
    typeof signals.domainAgeDays === "number" &&
    signals.domainAgeDays >= ESTABLISHED_DOMAIN_AGE_DAYS;

  if (isEstablishedAndAuthenticated) {
    return {
      score: 95,
      outcome: "SAFE_INBOX",
      breakdown: [{
        label: `SPF passed on a domain registered ${signals.domainAgeDays} days ago (first-time sender fast-pass)`,
        delta: 95
      }]
    };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;
  breakdown.push({ label: "Base score (unknown sender)", delta: SCORE_WEIGHTS.BASE_SCORE });

  if (signals.dkimSpfPass === false) {
    score += SCORE_WEIGHTS.DKIM_SPF_FAIL;
    breakdown.push({ label: "SPF/DKIM authentication failed", delta: SCORE_WEIGHTS.DKIM_SPF_FAIL });
  }

  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    breakdown.push({
      label: `Homoglyph/typosquat match to ${signals.typosquat.brand} (${Math.round(signals.typosquat.score * 100)}% similar)`,
      delta: SCORE_WEIGHTS.TYPOSQUAT_MATCH
    });
  }

  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    breakdown.push({
      label: `Domain registered ${signals.domainAgeDays} days ago`,
      delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D
    });
  }

  score = Math.max(0, Math.min(100, score));

  let outcome;
  if (score >= 80) outcome = "SAFE_INBOX";
  else if (score >= 40) outcome = "WARNING_BANNER";
  else outcome = "QUARANTINE";

  return { score, outcome, breakdown };
}

if (typeof module !== "undefined") {
  module.exports = { computeTrustScore, SCORE_WEIGHTS, TYPOSQUAT_SIMILARITY_THRESHOLD };
}
