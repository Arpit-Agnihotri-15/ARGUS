/**
 * Cumulative Trust Score Engine
 *
 * v0.3 rebalance: the previous version started every unknown sender at a
 * flat neutral 60 (already inside the warning band) and only fast-passed
 * senders that hit BOTH a strict SPF pass AND a 1-year+ domain age. Any
 * sender where a lookup simply returned null (e.g. RDAP didn't respond, or
 * an ESP-hosted mail subdomain didn't carry SPF at the exact queried
 * label) got stuck at 60 — a false "warning" for perfectly legitimate
 * senders like transactional platforms.
 *
 * New model: assume trust (100) by default and only subtract for actual
 * evidence of risk. Absence of a positive signal (a null/unavailable
 * lookup) is treated as neutral — it does NOT count against the sender.
 * Only a confirmed negative signal (explicit SPF fail, a real typosquat
 * match, or a confirmed very-young domain) reduces the score.
 */
const SCORE_WEIGHTS = {
  KNOWN_CONTACT: 100,          // Membrane 0 bypass
  NO_SPF_RECORD: -20,          // Membrane 1 — soft penalty; some legit senders skip SPF
  TYPOSQUAT_MATCH: -40,        // Membrane 2 — only applied above a similarity threshold
  DOMAIN_AGE_UNDER_30D: -35,   // Membrane 3 — the strongest single signal (per hackathon stat: 70%+ of phishing domains are <30 days old)
  BASE_SCORE: 100               // assume trust; penalties are earned, not the default
};

const TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82; // tune against your test set in Phase 3

/**
 * signals = {
 *   isKnownContact: boolean,
 *   dkimSpfPass: boolean | null,   // null = check unavailable, treat as neutral (no penalty)
 *   typosquat: { brand, score },   // from checkTyposquat()
 *   domainAgeDays: number | null   // null = RDAP lookup unavailable, treat as neutral (no penalty)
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

  let score = SCORE_WEIGHTS.BASE_SCORE;

  // Only an EXPLICIT fail (false) is penalized. null (lookup unavailable/subdomain
  // without its own SPF record) is neutral — it's common for legitimate senders.
  if (signals.dkimSpfPass === false) {
    score += SCORE_WEIGHTS.NO_SPF_RECORD;
    breakdown.push({ label: "No SPF record published on sending domain", delta: SCORE_WEIGHTS.NO_SPF_RECORD });
  }

  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    breakdown.push({
      label: `Homoglyph/typosquat match to ${signals.typosquat.brand} (${Math.round(signals.typosquat.score * 100)}% similar)`,
      delta: SCORE_WEIGHTS.TYPOSQUAT_MATCH
    });
  }

  // Only a CONFIRMED young domain (a real number under 30) is penalized.
  // null (RDAP unavailable) is neutral.
  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    breakdown.push({
      label: `Domain registered only ${signals.domainAgeDays} days ago`,
      delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D
    });
  }

  if (breakdown.length === 0) {
    breakdown.push({ label: "No risk signals detected on first-time sender", delta: 0 });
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
