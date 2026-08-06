/**
 * Cumulative Trust Score Engine — v0.9
 *
 * Changes from v0.8 (round-6 fix):
 * - Gmail/Outlook's native spam classification is no longer a hard override.
 *   Previously, `nativeSpamFlag` short-circuited the entire pipeline (SPF,
 *   domain age, typosquat, content, links never even ran) and forced a fixed
 *   score of 5 / QUARANTINE — i.e. the whole verdict was really just Gmail's
 *   own Spam/Not-Spam bit relabeled. That's backwards for a tool whose job is
 *   to give an *independent* evidence-based read on a sender. The platform
 *   flag is now folded into the same weighted pipeline as every other signal,
 *   with a deliberately small weight (`PLATFORM_SPAM_FLAG`, -5) — a minor
 *   contributing note, not the deciding factor. The final score/outcome is
 *   now always driven by the combined evidence: sender auth (SPF), domain
 *   age, typosquat/homograph match, content phrases, and link analysis.
 *
 * Changes from v0.5:
 * - "Unverifiable" penalty: if BOTH SPF and domain-age come back null (we
 *   genuinely couldn't check anything), that's now a small -10 rather than
 *   fully neutral. Pure neutrality let too many unverifiable senders sit at
 *   100, which is why v0.5 testing showed almost everything scoring 95-100.
 *   This is deliberately much smaller than a confirmed-fail penalty (-20/-35)
 *   — "couldn't check" is not the same risk level as "checked and failed".
 * - Always-present `stats` block (links scanned/flagged, sender domain age,
 *   phrase match count, severity label) so a scan always surfaces concrete
 *   numbers, not just a list that's empty when nothing was flagged.
 * - Expanded RISK_PHRASES list (was 15, now ~30) to catch a wider range of
 *   real scam/phishing phrasing.
 * - `provisional` flag support: when called with signals.provisional=true
 *   (used for the OTP fast-lane / instant badge in content.js), skips the
 *   unverifiable penalty since network checks haven't run yet by design —
 *   avoids incorrectly penalizing a provisional score for lookups that
 *   simply haven't happened yet.
 */
const SCORE_WEIGHTS = {
  BASE_SCORE: 100,
  NO_SPF_RECORD: -20,
  TYPOSQUAT_MATCH: -40,
  DOMAIN_AGE_UNDER_30D: -35,
  UNVERIFIABLE_SENDER: -10,
  CONTENT_KEYWORD_PENALTY: -12,
  CONTENT_KEYWORD_CAP: -48,
  LINK_IP_LITERAL: -25,
  LINK_SHORTENER: -15,
  LINK_ANCHOR_MISMATCH: -25,
  LINK_TYPOSQUAT: -40,
  LINK_YOUNG_DOMAIN: -30,
  // v0.10 "strengthen URL analysis" additions:
  LINK_INSECURE_SCHEME: -8,       // plain http:// instead of https://
  LINK_MIXED_SCRIPT: -30,         // homograph: Latin mixed with Cyrillic/Greek in the hostname
  LINK_PUNYCODE: -15,             // xn-- encoded hostname label
  LINK_BRAND_IMPERSONATION: -40,  // a protected brand name literally present in a subdomain of a non-brand domain
  LINK_SUSPICIOUS_STRUCTURE: -12, // embedded userinfo, deep subdomain chains, open-redirect params (per finding)
  LINK_MALICIOUS_EXTENSION: -45,  // link path ends in a risky executable/script extension
  LINK_BLACKLISTED: -60,          // resolves NXDOMAIN on a threat-intel DNS resolver but not the standard one
  LINK_UNREACHABLE: -10,          // live HEAD check failed outright (DNS/connection/TLS error)
  LINK_REDIRECTED_HOST: -15,      // live check found a redirect to a different host than the link shown
  LINK_LIVE_DOWNLOAD: -45,        // live check's response headers indicate a direct file download
  LINK_RISK_CAP: -70,
  // Deliberately the smallest penalty in the whole table. Gmail/Outlook's
  // own spam classification is a useful hint but not something we take on
  // faith — it contributes a minor nudge to the evidence-based score
  // instead of dictating the outcome by itself.
  PLATFORM_SPAM_FLAG: -5
};

const TYPOSQUAT_SIMILARITY_THRESHOLD = 0.82;

const RISK_PHRASES = [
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

function buildVerdict(outcome, summary, isKnownContact) {
  if (isKnownContact) {
    return { icon: "✅", title: "Trusted contact", message: "This sender is in your known contacts list." };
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
 *   linkSignals: { ipLiteralCount, shortenerCount, anchorMismatchCount, typosquatDomains, youngDomains, linksScanned },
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
    const verdict = buildVerdict("SAFE_INBOX", summary, true);
    stats.severity = "Low";
    return { score: 100, outcome: "SAFE_INBOX", breakdown: [{ label: verdict.message, delta: 100 }], summary, verdict, stats };
  }

  let score = SCORE_WEIGHTS.BASE_SCORE;

  // Gmail/Outlook's own spam classification is one signal among many, not a
  // verdict we inherit wholesale — see the header comment. It contributes
  // the smallest penalty on the table and never bypasses the rest of the
  // evidence-based checks below (SPF, domain age, typosquat, content, links).
  if (signals.nativeSpamFlag) {
    score += SCORE_WEIGHTS.PLATFORM_SPAM_FLAG;
    summary.platform.push({
      label: "Mail platform previously flagged this sender as spam (minor factor, not the deciding signal)",
      delta: SCORE_WEIGHTS.PLATFORM_SPAM_FLAG
    });
  }

  if (signals.dkimSpfPass === false) {
    score += SCORE_WEIGHTS.NO_SPF_RECORD;
    summary.sender.push({ label: "No SPF record published on sending domain", delta: SCORE_WEIGHTS.NO_SPF_RECORD });
  }

  if (signals.typosquat && signals.typosquat.score >= TYPOSQUAT_SIMILARITY_THRESHOLD) {
    score += SCORE_WEIGHTS.TYPOSQUAT_MATCH;
    summary.sender.push({
      label: `Sender domain is a likely typosquat of ${signals.typosquat.brand} (${Math.round(signals.typosquat.score * 100)}% similar)`,
      delta: SCORE_WEIGHTS.TYPOSQUAT_MATCH
    });
  }

  if (typeof signals.domainAgeDays === "number" && signals.domainAgeDays < 30) {
    score += SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D;
    summary.sender.push({ label: `Sender domain registered only ${signals.domainAgeDays} days ago`, delta: SCORE_WEIGHTS.DOMAIN_AGE_UNDER_30D });
  }

  // Unverifiable sender: both checks came back null AND this isn't a provisional
  // (pre-network) pass. Small penalty — "couldn't verify" is not "confirmed clean".
  if (!signals.provisional && signals.dkimSpfPass === null && signals.domainAgeDays === null) {
    score += SCORE_WEIGHTS.UNVERIFIABLE_SENDER;
    summary.sender.push({ label: "Sender authenticity could not be verified (SPF and domain-age lookups both unavailable)", delta: SCORE_WEIGHTS.UNVERIFIABLE_SENDER });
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
    if (ls.insecureSchemeCount > 0) {
      rawLinkPenalty += ls.insecureSchemeCount * SCORE_WEIGHTS.LINK_INSECURE_SCHEME;
      flaggedCount += ls.insecureSchemeCount;
      summary.links.push({ label: `${ls.insecureSchemeCount} link(s) use plain http:// instead of https://`, delta: null });
    }
    for (const domain of ls.mixedScriptDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_MIXED_SCRIPT;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${domain} mixes Latin with another alphabet (Cyrillic/Greek) — a common homograph trick`, delta: null });
    }
    for (const domain of ls.punycodeDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_PUNYCODE;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${domain} uses punycode (xn--) encoding`, delta: null });
    }
    for (const d of ls.brandImpersonationDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_BRAND_IMPERSONATION;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${d.domain} contains "${d.brand}" but isn't actually that domain`, delta: null });
    }
    for (const f of ls.suspiciousStructureFindings || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_SUSPICIOUS_STRUCTURE;
      flaggedCount += 1;
      summary.links.push({ label: `Suspicious link structure: ${f.flag}`, delta: null });
    }
    for (const f of ls.maliciousExtensionLinks || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_MALICIOUS_EXTENSION;
      flaggedCount += 1;
      summary.links.push({ label: `Link points to a downloadable .${f.extension} file — a common malware delivery pattern`, delta: null });
    }
    for (const domain of ls.blacklistedDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_BLACKLISTED;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${domain} is flagged on a threat-intelligence blocklist`, delta: null });
    }
    for (const u of ls.unreachableOrInvalidTls || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_UNREACHABLE;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${u.domain} could not be reached securely (${u.error})`, delta: null });
    }
    for (const r of ls.redirectedDomains || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_REDIRECTED_HOST;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${r.domain} redirects to a different domain (${r.finalUrl})`, delta: null });
    }
    for (const d of ls.liveDownloadLinks || []) {
      rawLinkPenalty += SCORE_WEIGHTS.LINK_LIVE_DOWNLOAD;
      flaggedCount += 1;
      summary.links.push({ label: `Link domain ${d.domain} serves a direct file download (${d.contentType})`, delta: null });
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

  const verdict = buildVerdict(outcome, summary, false);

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

  // Same minimal-weight treatment as the full scorer — a platform spam flag
  // nudges the preliminary score but never decides it on its own.
  if (signals.nativeSpamFlag) {
    score += SCORE_WEIGHTS.PLATFORM_SPAM_FLAG;
    notes.push("platform previously flagged as spam (minor factor)");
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
