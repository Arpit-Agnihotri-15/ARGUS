/**
 * Cumulative Trust Score Engine — v0.8 (A.E.G.I.S.)
 *
 * Changes from v0.7:
 * - Gmail/Outlook's native spam classification no longer short-circuits the
 *   pipeline. Previously `nativeSpamFlag` forced score=5/QUARANTINE outright
 *   and skipped every other membrane. It's now one signal among many with a
 *   deliberately small weight (NATIVE_SPAM_FLAG) — real evidence (SPF/DMARC,
 *   domain age, typosquat, content, link analysis) drives the score instead.
 *   A platform's spam folder can be wrong in both directions (aggressive
 *   filters catch legitimate mail; sophisticated phishing slips through), so
 *   it shouldn't unilaterally decide the outcome.
 * - Added DMARC as a second, independent authentication signal alongside
 *   SPF (`NO_DMARC_RECORD`) — see lib/doh.js's checkDmarcRecord.
 * - Added weights for the deeper URL/link checks in lib/urlAnalysis.js and
 *   lib/urlLive.js: insecure (http) links and redirects, suspicious TLDs,
 *   open-redirect-style query parameters, malicious download extensions,
 *   brand impersonation, and cross-domain redirect chains.
 * - "Unverifiable" penalty: if SPF, DMARC, and domain-age all come back null
 *   (we genuinely couldn't check anything), that's a small -10 rather than
 *   fully neutral — "couldn't check" is still not the same as "checked and
 *   clean", but it's deliberately much smaller than a confirmed-fail penalty.
 * - Always-present `stats` block (links scanned/flagged, sender domain age,
 *   phrase match count, severity label) so a scan always surfaces concrete
 *   numbers, not just a list that's empty when nothing was flagged.
 * - `provisional` flag support: when called with signals.provisional=true
 *   (used for the OTP fast-lane / instant badge in content.js), skips the
 *   unverifiable penalty since network checks haven't run yet by design —
 *   avoids incorrectly penalizing a provisional score for lookups that
 *   simply haven't happened yet.
 */
var SCORE_WEIGHTS = {
  BASE_SCORE: 100,
  NO_SPF_RECORD: -18,
  NO_DMARC_RECORD: -10,
  TYPOSQUAT_MATCH: -40,
  DOMAIN_AGE_UNDER_30D: -35,
  UNVERIFIABLE_SENDER: -10,
  NATIVE_SPAM_FLAG: -12, // minimal weight — one signal among many, never a sole verdict
  CONTENT_KEYWORD_PENALTY: -12,
  CONTENT_KEYWORD_CAP: -48,
  LINK_IP_LITERAL: -25,
  LINK_SHORTENER: -15,
  LINK_ANCHOR_MISMATCH: -25,
  LINK_TYPOSQUAT: -40,
  LINK_YOUNG_DOMAIN: -30,
  LINK_INSECURE_HTTP: -8,
  LINK_SUSPICIOUS_TLD: -10,
  LINK_SUSPICIOUS_PARAM: -18,
  LINK_MALICIOUS_DOWNLOAD: -35,
  LINK_BRAND_IMPERSONATION: -35,
  LINK_INSECURE_REDIRECT: -12,
  LINK_CROSS_DOMAIN_REDIRECT: -20,
  LINK_RISK_CAP: -60
};

var TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82;

var RISK_PHRASES = [
  /free\s+credits?/i, /no\s+purchase\s+necessary/i, /act\s+now/i, /limited\s+time/i,
  /verify\s+your\s+account/i, /account\s+(will be\s+)?suspend/i, /wire\s+transfer/i,
  /gift\s?card/i, /click\s+here\s+(immediately|now)/i, /urgent\s+action\s+required/i,
  /you\s+have\s+won/i, /claim\s+your\s+(prize|reward|refund)/i,
  /guaranteed\s+(returns?|income|profit)/i, /\d+x\s+(more|less|cheaper)/i,
  /add\s+a\s+card\s+to\s+(unlock|claim)/i,
  /confirm\s+your\s+(identity|password|details)/i, /unusual\s+(sign-?in|activity|login)/i,
  /your\s+(order|package|delivery)\s+(is\s+)?(on\s+hold|delayed|pending)/i,
  /update\s+your\s+(payment|billing)\s+information/i, /security\s+alert/i,
  /this\s+link\s+expires/i, /respond\s+within\s+24\s+hours/i, /final\s+notice/i,
  /you\s+(have\s+been\s+)?selected/i, /tax\s+refund/i, /crypto(currency)?\s+(giveaway|bonus)/i,
  /double\s+your\s+(investment|money)/i, /work\s+from\s+home.{0,15}\$\d/i,
  /congratulations.{0,20}winner/i, /reset\s+your\s+password\s+immediately/i,
  /unauthorized\s+(access|transaction|charge)/i
];

function scanContentRisk(text) {
  if (!text) return [];
  return RISK_PHRASES.map(re => re.exec(text)).filter(Boolean).map(m => m[0]);
}

function severityLabel(score) {
  if (score >= 80) return "Low";
  if (score >= 40) return "Moderate";
  return "High";
}

function buildVerdict(outcome, summary, isKnownContact, nativeSpamFlag) {
  if (isKnownContact) {
    return { icon: "✅", title: "Trusted contact", message: "This sender is in your known contacts list." };
  }

  const active = Object.keys(summary).filter(k => summary[k].length > 0);
  const platformNote = nativeSpamFlag ? " The mail platform also flagged this sender as spam." : "";

  if (outcome === "SAFE_INBOX") {
    return active.length === 0
      ? { icon: "✅", title: "Verified sender", message: `No risk signals detected. Safe to engage normally.${platformNote}` }
      : { icon: "✅", title: "Mostly verified", message: `Minor notes found but nothing risky enough to flag (${active.join(", ")}).${platformNote}` };
  }

  if (outcome === "WARNING_BANNER") {
    if (active.includes("links") && !active.includes("content")) {
      return { icon: "⚠️", title: "Unfamiliar links", message: `One or more links point to an unfamiliar or newly registered domain. Hover before clicking — don't tap directly.${platformNote}` };
    }
    if (active.includes("content") && !active.includes("links")) {
      return { icon: "⚠️", title: "Suspicious language", message: `This message uses urgency or reward language common in scams. Confirm the sender through another channel before acting.${platformNote}` };
    }
    return { icon: "⚠️", title: "Unverified sender", message: `This sender is new or only partially verified. Proceed with caution.${platformNote}` };
  }

  if (active.length >= 2) {
    return { icon: "🚫", title: "High risk", message: `This message combines multiple risk signals (${active.join(", ")}) — a classic phishing pattern. Treat as high risk.${platformNote}` };
  }
  if (active.includes("links")) {
    return { icon: "🚫", title: "Dangerous links", message: `Links in this message point to a suspicious or newly registered domain. Do not click.${platformNote}` };
  }
  if (nativeSpamFlag) {
    return { icon: "🚫", title: "High-risk sender", message: "Flagged by the mail platform's spam filter, and the evidence-based scan agrees this sender is high-risk." };
  }
  return { icon: "🚫", title: "High-risk sender", message: "Multiple risk signals detected. Do not click links or download attachments." };
}

/**
 * signals = {
 *   isKnownContact, dkimSpfPass, dmarcPass, typosquat, domainAgeDays,
 *   nativeSpamFlag (minimal weight only — see NATIVE_SPAM_FLAG), contentText,
 *   linkSignals: {
 *     ipLiteralCount, shortenerCount, anchorMismatchCount, typosquatDomains, youngDomains,
 *     insecureHttpCount, suspiciousTldCount, suspiciousParamCount, maliciousDownloadCount,
 *     brandImpersonationDomains, insecureRedirectDomains, crossDomainRedirects, linksScanned
 *   },
 *   provisional: boolean   // true = instant local-only pass, network checks haven't run yet
 * }
 */
function computeTrustScore(signals) {
  const summary = { sender: [], content: [], links: [], platform: [] };
  const stats = {
    linksScanned: signals.linkSignals?.linksScanned ?? 0,
    linksFlagged: 0,
    senderDomainAgeDays: typeof signals.domainAgeDays === "number" ? signals.domainAgeDays : null,
    contentPhraseCount: 0,
    severity: "Low"
  };

  if (signals.isKnownContact) {
    const verdict = buildVerdict("SAFE_INBOX", summary, true, false);
    stats.severity = "Low";
    return { score: 100, outcome: "SAFE_INBOX", breakdown: [{ label: verdict.message, delta: 100 }], summary, verdict, stats };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;

  // v0.8: the mail platform's own spam/not-spam classification is now just
  // one evidence-based signal with a small, fixed weight — it no longer
  // overrides or skips every other membrane the way it used to.
  if (signals.nativeSpamFlag) {
    score += SCORE_WEIGHTS.NATIVE_SPAM_FLAG;
    summary.platform.push({ label: "Mail platform classified this sender as spam", delta: SCORE_WEIGHTS.NATIVE_SPAM_FLAG });
  }

  if (signals.dkimSpfPass === false) {
    score += SCORE_WEIGHTS.NO_SPF_RECORD;
    summary.sender.push({ label: "No SPF record published on sending domain", delta: SCORE_WEIGHTS.NO_SPF_RECORD });
  }

  if (signals.dmarcPass === false) {
    score += SCORE_WEIGHTS.NO_DMARC_RECORD;
    summary.sender.push({ label: "No DMARC policy published on sending domain", delta: SCORE_WEIGHTS.NO_DMARC_RECORD });
  }

  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    summary.sender.push({
      label: `Sender domain is a likely typosquat/homograph of ${signals.typosquat.brand} (${Math.round(signals.typosquat.score * 100)}% similar)`,
      delta: SCORE_WEIGHTS.TYPOSQUAT_MATCH
    });
  }

  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    summary.sender.push({ label: `Sender domain registered only ${signals.domainAgeDays} days ago`, delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D });
  }

  // Unverifiable sender: SPF, DMARC, and domain-age all came back null AND
  // this isn't a provisional (pre-network) pass. Small penalty — "couldn't
  // verify" is not "confirmed clean".
  if (!signals.provisional && signals.dkimSpfPass === null && signals.dmarcPass === null && signals.domainAgeDays === null) {
    score += SCORE_WEIGHTS.UNVERIFIABLE_SENDER;
    summary.sender.push({ label: "Sender authenticity could not be verified (SPF, DMARC, and domain-age lookups all unavailable)", delta: SCORE_WEIGHTS.UNVERIFIABLE_SENDER });
  }

  const matchedPhrases = scanContentRisk(signals.contentText);
  stats.contentPhraseCount = matchedPhrases.length;
  if (matchedPhrases.length > 0) {
    const penalty = Math.max(matchedPhrases.length * SCORE_WEIGHTS.CONTENT_KEYWORD_PENALTY, SCORE_WEIGHTS.CONTENT_KEYWORD_CAP);
    score += penalty;
    summary.content.push({
      label: `${matchedPhrases.length} promotional/scam phrase(s) matched: "${matchedPhrases.slice(0, 3).join('", "')}"${matchedPhrases.length > 3 ? ", …" : ""}`,
      delta: penalty
    });
  }

  const ls = signals.linkSignals;
  if (ls) {
    let rawLinkPenalty = 0;
    let flaggedCount = 0;
    if (ls.ipLiteralCount > 0) {
      rawLinkPenalty += ls.ipLiteralCount * SCORE_WEIGHTS.LINK_IP_LITERAL;
      flaggedCount += ls.ipLiteralCount;
      summary.links.push({ label: `${ls.ipLiteralCount} link(s) point directly to an IP address instead of a domain name`, delta: null });
    }
    if (ls.shortenerCount > 0) {
      rawLinkPenalty += ls.shortenerCount * SCORE_WEIGHTS.LINK_SHORTENER;
      flaggedCount += ls.shortenerCount;
      summary.links.push({ label: `${ls.shortenerCount} link(s) use a URL shortener, hiding the real destination`, delta: null });
    }
    if (ls.anchorMismatchCount > 0) {
      rawLinkPenalty += ls.anchorMismatchCount * SCORE_WEIGHTS.LINK_ANCHOR_MISMATCH;
      flaggedCount += ls.anchorMismatchCount;
      summary.links.push({ label: `${ls.anchorMismatchCount} link(s) show one destination as text but point somewhere else`, delta: null });
    }
    for (const d of ls.typosquatDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_TYPOSQUAT;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${d.domain} is a likely typosquat of ${d.brand} (${Math.round(d.score * 100)}% similar)`, delta: null });
    }
    for (const d of ls.youngDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_YOUNG_DOMAIN;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${d.domain} was registered only ${d.ageDays} days ago`, delta: null });
    }
    if (ls.insecureHttpCount > 0) {
      rawLinkPenalty += ls.insecureHttpCount * SCORE_WEIGHTS.LINK_INSECURE_HTTP;
      flaggedCount += ls.insecureHttpCount;
      summary.links.push({ label: `${ls.insecureHttpCount} link(s) use plain http:// instead of https://`, delta: null });
    }
    if (ls.suspiciousTldCount > 0) {
      rawLinkPenalty += ls.suspiciousTldCount * SCORE_WEIGHTS.LINK_SUSPICIOUS_TLD;
      flaggedCount += ls.suspiciousTldCount;
      summary.links.push({ label: `${ls.suspiciousTldCount} link(s) use a domain extension commonly abused for phishing`, delta: null });
    }
    if (ls.suspiciousParamCount > 0) {
      rawLinkPenalty += ls.suspiciousParamCount * SCORE_WEIGHTS.LINK_SUSPICIOUS_PARAM;
      flaggedCount += ls.suspiciousParamCount;
      summary.links.push({ label: `${ls.suspiciousParamCount} link(s) carry an open-redirect-style parameter that could forward you elsewhere`, delta: null });
    }
    if (ls.maliciousDownloadCount > 0) {
      rawLinkPenalty += ls.maliciousDownloadCount * SCORE_WEIGHTS.LINK_MALICIOUS_DOWNLOAD;
      flaggedCount += ls.maliciousDownloadCount;
      summary.links.push({ label: `${ls.maliciousDownloadCount} link(s) point directly to an executable/installer-type file`, delta: null });
    }
    for (const d of ls.brandImpersonationDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_BRAND_IMPERSONATION;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${d.domain} references "${d.brand}" but isn't that brand's real domain`, delta: null });
    }
    for (const d of ls.insecureRedirectDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_INSECURE_REDIRECT;
      flaggedCount += 1;
      summary.links.push({ label: `Link ${d.domain} ultimately lands on an insecure (http://) page`, delta: null });
    }
    for (const d of ls.crossDomainRedirects || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_CROSS_DOMAIN_REDIRECT;
      flaggedCount += 1;
      summary.links.push({ label: `Link ${d.domain} redirects to a completely different domain (${d.finalUrl})`, delta: null });
    }

    stats.linksFlagged = flaggedCount;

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

  stats.severity = severityLabel(score);

  const breakdown = [...summary.sender, ...summary.content, ...summary.links, ...summary.platform];
  if (breakdown.length === 0) breakdown.push({ label: "No risk signals detected on first-time sender", delta: 0 });

  const verdict = buildVerdict(outcome, summary, false, signals.nativeSpamFlag);

  return { score, outcome, breakdown, summary, verdict, stats };
}

/**
 * Instant, network-free pass — used for the two-phase display (issue #6):
 * content.js calls this synchronously the moment a sender is detected, so
 * something meaningful renders in milliseconds instead of waiting on the
 * SPF/RDAP round trip. It only uses signals that never require a network
 * call: known-contact status, native spam flag, sender-domain typosquat
 * (pure Levenshtein, local), and content keyword matches (regex, local).
 * The authoritative result from computeTrustScore() replaces this once the
 * real network checks resolve — this is explicitly marked provisional so
 * the UI can label it as such and never treat it as final.
 */
function computeQuickScore(signals) {
  if (signals.isKnownContact) {
    return { score: 100, outcome: "SAFE_INBOX", provisional: true, verdict: { icon: "✅", title: "Trusted contact", message: "Checking further details…" } };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;
  const notes = [];

  // v0.8: platform spam flag is minimal-weight evidence here too, not an
  // instant override — the full scan (SPF/DMARC/domain age/links) still runs.
  if (signals.nativeSpamFlag) {
    score += SCORE_WEIGHTS.NATIVE_SPAM_FLAG;
    notes.push("Platform flagged as spam");
  }

  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    notes.push(`Likely typosquat of ${signals.typosquat.brand}`);
  }
  const matchedPhrases = scanContentRisk(signals.contentText);
  if (matchedPhrases.length > 0) {
    score += Math.max(matchedPhrases.length * SCORE_WEIGHTS.CONTENT_KEYWORD_PENALTY, SCORE_WEIGHTS.CONTENT_KEYWORD_CAP);
    notes.push(`${matchedPhrases.length} risk phrase(s) matched`);
  }

  score = Math.max(0, Math.min(100, score));
  let outcome = score >= 80 ? "SAFE_INBOX" : score >= 40 ? "WARNING_BANNER" : "QUARANTINE";

  return {
    score, outcome, provisional: true,
    verdict: {
      icon: outcome === "SAFE_INBOX" ? "⏳" : outcome === "WARNING_BANNER" ? "⚠️" : "🚫",
      title: "Checking…",
      message: notes.length ? `Preliminary: ${notes.join(", ")}. Verifying sender authenticity…` : "Preliminary check clear. Verifying sender authenticity…"
    }
  };
}

if (typeof module !== "undefined") {
  module.exports = { computeTrustScore, computeQuickScore, SCORE_WEIGHTS, TYPOSQUAT_SIMILARITY_THRESHOLD, scanContentRisk, buildVerdict, severityLabel };
}
