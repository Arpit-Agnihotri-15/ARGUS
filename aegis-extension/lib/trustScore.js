/**
 * Cumulative Trust Score Engine
 *
 * v0.4 fix: v0.3's "trust by default" rebalance overcorrected. A sender
 * that tripped none of the three narrow technical signals (SPF explicit
 * fail, top-10-brand typosquat, RDAP-confirmed <30-day domain) defaulted
 * straight to 100 — even an email Gmail itself had already classified as
 * spam. Two new signals close that hole:
 *
 * 1. nativeSpamFlag — if the page itself is showing Gmail's/Outlook's own
 *    "this was identified as spam" banner, that's a strong, free, reliable
 *    signal we were previously throwing away. It now hard-overrides the
 *    score to QUARANTINE regardless of what our own membranes found.
 * 2. contentRiskKeywords — a lightweight scan of the subject/body for
 *    common promotional-scam / social-engineering phrasing ("free credits",
 *    "no purchase necessary", "act now", "verify your account", "wire
 *    transfer", etc). This is deliberately a blunt keyword pass, not NLP —
 *    good enough to catch generic marketing-spam and phishing language
 *    that a purely domain/auth-based pipeline will never see.
 */
const SCORE_WEIGHTS = {
  KNOWN_CONTACT: 100,           // Membrane 0 bypass
  NO_SPF_RECORD: -20,           // Membrane 1 — soft penalty; some legit senders skip SPF
  TYPOSQUAT_MATCH: -40,         // Membrane 2 — only applied above a similarity threshold
  DOMAIN_AGE_UNDER_30D: -35,    // Membrane 3
  CONTENT_KEYWORD_PENALTY: -12, // Membrane 4 (new) — per distinct risky phrase matched, capped
  CONTENT_KEYWORD_CAP: -48,     // don't let keyword matches alone wipe the score below this
  BASE_SCORE: 100
};

const TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82;

// Deliberately blunt — promotional-scam and social-engineering phrasing,
// not a spam classifier. Expand this list as you build your Phase 3 test set.
const RISK_PHRASES = [
  /free\s+credits?/i,
  /no\s+purchase\s+necessary/i,
  /act\s+now/i,
  /limited\s+time/i,
  /verify\s+your\s+account/i,
  /account\s+(will be\s+)?suspend/i,
  /wire\s+transfer/i,
  /gift\s?card/i,
  /click\s+here\s+(immediately|now)/i,
  /urgent\s+action\s+required/i,
  /you\s+have\s+won/i,
  /claim\s+your\s+(prize|reward|refund)/i,
  /guaranteed\s+(returns?|income|profit)/i,
  /\d+x\s+(more|less|cheaper)/i,
  /add\s+a\s+card\s+to\s+(unlock|claim)/i
];

function scanContentRisk(text) {
  if (!text) return [];
  return RISK_PHRASES
    .map(re => re.exec(text))
    .filter(Boolean)
    .map(m => m[0]);
}

/**
 * signals = {
 *   isKnownContact: boolean,
 *   dkimSpfPass: boolean | null,
 *   typosquat: { brand, score },
 *   domainAgeDays: number | null,
 *   nativeSpamFlag: boolean,        // NEW — platform already flagged this as spam
 *   contentText: string             // NEW — subject + visible body snippet for keyword scan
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

  // Hard override: trust the platform's own spam classifier when present.
  // This is not something our membranes should try to out-vote.
  if (signals.nativeSpamFlag) {
    return {
      score: 5,
      outcome: "QUARANTINE",
      breakdown: [{ label: "Already classified as spam by the mail platform", delta: -95 }]
    };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;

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

  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    breakdown.push({
      label: `Domain registered only ${signals.domainAgeDays} days ago`,
      delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D
    });
  }

  const matchedPhrases = scanContentRisk(signals.contentText);
  if (matchedPhrases.length > 0) {
    const rawPenalty = matchedPhrases.length * SCORE_WEIGHTS.CONTENT_KEYWORD_PENALTY;
    const penalty = Math.max(rawPenalty, SCORE_WEIGHTS.CONTENT_KEYWORD_CAP);
    score += penalty;
    breakdown.push({
      label: `${matchedPhrases.length} promotional/scam phrase(s) matched: "${matchedPhrases.slice(0, 3).join('", "')}"${matchedPhrases.length > 3 ? ", …" : ""}`,
      delta: penalty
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
  module.exports = { computeTrustScore, SCORE_WEIGHTS, TYPOSQUAT_SIMILARITY_THRESHOLD, scanContentRisk };
}
