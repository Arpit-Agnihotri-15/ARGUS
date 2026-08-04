/**
 * Cumulative Trust Score Engine — v0.5
 *
 * Still the same 4 membranes (whitelist, auth, visual/typosquat, domain age)
 * plus the v0.4 content-keyword and native-spam additions — this version
 * extends Membrane 2's "visual similarity" concept to cover link
 * destinations too (not just the sender domain), and restructures the
 * output into categorized rows (sender/content/links/platform) with a
 * synthesized plain-English verdict, instead of one flat bullet list.
 *
 * Priority order (NOT one flat equation — the two bypasses below short-
 * circuit everything else, they are not terms summed into the same score):
 *   1. Known contact      -> 100, stop.
 *   2. Native spam flag    -> 5, stop.
 *   3. Otherwise: start at 100, subtract only for CONFIRMED signals.
 */
const SCORE_WEIGHTS = {
  BASE_SCORE: 100,

  // Membrane 1 — auth
  NO_SPF_RECORD: -20,

  // Membrane 2 — sender domain visual similarity
  TYPOSQUAT_MATCH: -40,

  // Membrane 3 — domain age
  DOMAIN_AGE_UNDER_30D: -35,

  // Membrane 4 — content keywords
  CONTENT_KEYWORD_PENALTY: -12,
  CONTENT_KEYWORD_CAP: -48,

  // Link reputation (extends Membrane 2 to link destinations)
  LINK_IP_LITERAL: -25,
  LINK_SHORTENER: -15,
  LINK_ANCHOR_MISMATCH: -25,
  LINK_TYPOSQUAT: -40,
  LINK_YOUNG_DOMAIN: -30,
  LINK_RISK_CAP: -50
};

const TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82;

const RISK_PHRASES = [
  /free\s+credits?/i, /no\s+purchase\s+necessary/i, /act\s+now/i, /limited\s+time/i,
  /verify\s+your\s+account/i, /account\s+(will be\s+)?suspend/i, /wire\s+transfer/i,
  /gift\s?card/i, /click\s+here\s+(immediately|now)/i, /urgent\s+action\s+required/i,
  /you\s+have\s+won/i, /claim\s+your\s+(prize|reward|refund)/i,
  /guaranteed\s+(returns?|income|profit)/i, /\d+x\s+(more|less|cheaper)/i,
  /add\s+a\s+card\s+to\s+(unlock|claim)/i
];

function scanContentRisk(text) {
  if (!text) return [];
  return RISK_PHRASES.map(re => re.exec(text)).filter(Boolean).map(m => m[0]);
}

/**
 * Builds a plain-English verdict line from which categories fired.
 * This is the sentence a non-technical user should be able to act on
 * without reading the itemized breakdown at all.
 */
function buildVerdict(outcome, summary, isKnownContact, nativeSpamFlag) {
  if (isKnownContact) {
    return { icon: "✅", title: "Trusted contact", message: "This sender is in your known contacts list." };
  }
  if (nativeSpamFlag) {
    return { icon: "🚫", title: "Platform-flagged spam", message: "Already classified as spam by the mail platform. Content hidden for your safety." };
  }

  const active = Object.keys(summary).filter(k => summary[k].length > 0);

  if (outcome === "SAFE_INBOX") {
    return active.length === 0
      ? { icon: "✅", title: "Verified sender", message: "No risk signals detected. Safe to engage normally." }
      : { icon: "✅", title: "Mostly verified", message: `Minor notes found but nothing risky enough to flag (${active.join(", ")}).` };
  }

  if (outcome === "WARNING_BANNER") {
    if (active.includes("links") && !active.includes("content")) {
      return { icon: "⚠️", title: "Unfamiliar links", message: "One or more links point to an unfamiliar or newly registered domain. Hover before clicking — don't tap directly." };
    }
    if (active.includes("content") && !active.includes("links")) {
      return { icon: "⚠️", title: "Suspicious language", message: "This message uses urgency or reward language common in scams. Confirm the sender through another channel before acting." };
    }
    return { icon: "⚠️", title: "Unverified sender", message: "This sender is new or only partially verified. Proceed with caution." };
  }

  // QUARANTINE
  if (active.length >= 2) {
    return { icon: "🚫", title: "High risk", message: `This message combines multiple risk signals (${active.join(", ")}) — a classic phishing pattern. Treat as high risk.` };
  }
  if (active.includes("links")) {
    return { icon: "🚫", title: "Dangerous links", message: "Links in this message point to a suspicious or newly registered domain. Do not click." };
  }
  return { icon: "🚫", title: "High-risk sender", message: "Multiple risk signals detected. Do not click links or download attachments." };
}

/**
 * signals = {
 *   isKnownContact, dkimSpfPass, typosquat, domainAgeDays,
 *   nativeSpamFlag, contentText,
 *   linkSignals: { ipLiteralCount, shortenerCount, anchorMismatchCount, typosquatDomains, youngDomains }
 * }
 */
function computeTrustScore(signals) {
  const summary = { sender: [], content: [], links: [], platform: [] };

  if (signals.isKnownContact) {
    const verdict = buildVerdict("SAFE_INBOX", summary, true, false);
    return { score: 100, outcome: "SAFE_INBOX", breakdown: [{ label: verdict.message, delta: 100 }], summary, verdict };
  }

  if (signals.nativeSpamFlag) {
    summary.platform.push({ label: "Already classified as spam by the mail platform", delta: -95 });
    const verdict = buildVerdict("QUARANTINE", summary, false, true);
    return { score: 5, outcome: "QUARANTINE", breakdown: summary.platform, summary, verdict };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;

  // Membrane 1
  if (signals.dkimSpfPass === false) {
    score += SCORE_WEIGHTS.NO_SPF_RECORD;
    summary.sender.push({ label: "No SPF record published on sending domain", delta: SCORE_WEIGHTS.NO_SPF_RECORD });
  }

  // Membrane 2 (sender domain)
  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    summary.sender.push({
      label: `Sender domain is a likely typosquat of ${signals.typosquat.brand} (${Math.round(signals.typosquat.score * 100)}% similar)`,
      delta: SCORE_WEIGHTS.TYPOSQUAT_MATCH
    });
  }

  // Membrane 3
  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    summary.sender.push({ label: `Sender domain registered only ${signals.domainAgeDays} days ago`, delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D });
  }

  // Membrane 4 — content
  const matchedPhrases = scanContentRisk(signals.contentText);
  if (matchedPhrases.length > 0) {
    const penalty = Math.max(matchedPhrases.length * SCORE_WEIGHTS.CONTENT_KEYWORD_PENALTY, SCORE_WEIGHTS.CONTENT_KEYWORD_CAP);
    score += penalty;
    summary.content.push({
      label: `${matchedPhrases.length} promotional/scam phrase(s) matched: "${matchedPhrases.slice(0, 3).join('", "')}"${matchedPhrases.length > 3 ? ", …" : ""}`,
      delta: penalty
    });
  }

  // Link reputation
  const ls = signals.linkSignals;
  if (ls) {
    let rawLinkPenalty = 0;
    if (ls.ipLiteralCount > 0) {
      rawLinkPenalty += ls.ipLiteralCount * SCORE_WEIGHTS.LINK_IP_LITERAL;
      summary.links.push({ label: `${ls.ipLiteralCount} link(s) point directly to an IP address instead of a domain name`, delta: null });
    }
    if (ls.shortenerCount > 0) {
      rawLinkPenalty += ls.shortenerCount * SCORE_WEIGHTS.LINK_SHORTENER;
      summary.links.push({ label: `${ls.shortenerCount} link(s) use a URL shortener, hiding the real destination`, delta: null });
    }
    if (ls.anchorMismatchCount > 0) {
      rawLinkPenalty += ls.anchorMismatchCount * SCORE_WEIGHTS.LINK_ANCHOR_MISMATCH;
      summary.links.push({ label: `${ls.anchorMismatchCount} link(s) show one destination as text but point somewhere else`, delta: null });
    }
    for (const d of ls.typosquatDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_TYPOSQUAT;
      summary.links.push({ label: `Link domain ${d.domain} is a likely typosquat of ${d.brand} (${Math.round(d.score * 100)}% similar)`, delta: null });
    }
    for (const d of ls.youngDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_YOUNG_DOMAIN;
      summary.links.push({ label: `Link domain ${d.domain} was registered only ${d.ageDays} days ago`, delta: null });
    }

    if (summary.links.length > 0) {
      const cappedLinkPenalty = Math.max(rawLinkPenalty, SCORE_WEIGHTS.LINK_RISK_CAP);
      score += cappedLinkPenalty;
      summary.links.push({ label: "Combined link risk applied to score", delta: cappedLinkPenalty });
    }
  }

  score = Math.max(0, Math.min(100, score));

  let outcome;
  if (score >= 80) outcome = "SAFE_INBOX";
  else if (score >= 40) outcome = "WARNING_BANNER";
  else outcome = "QUARANTINE";

  const breakdown = [...summary.sender, ...summary.content, ...summary.links, ...summary.platform];
  if (breakdown.length === 0) breakdown.push({ label: "No risk signals detected on first-time sender", delta: 0 });

  const verdict = buildVerdict(outcome, summary, false, false);

  return { score, outcome, breakdown, summary, verdict };
}

if (typeof module !== "undefined") {
  module.exports = { computeTrustScore, SCORE_WEIGHTS, TYPOSQUAT_SIMILARITY_THRESHOLD, scanContentRisk, buildVerdict };
}
