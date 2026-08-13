/**
 * Background service worker (Manifest V3).
 *
 * v0.6: OTP fast-lane (issue #1) — when content.js detects likely OTP/
 * verification-code content, it sets isLikelyOtp=true in the payload. This
 * skips the RDAP domain-age lookup (the slowest, most failure-prone call in
 * the whole pipeline) entirely, since a time-sensitive code shouldn't sit
 * waiting on a slow WHOIS-style lookup. SPF is still checked (Cloudflare's
 * DoH is fast and cheap) so OTP mail isn't scored blind on authenticity.
 */
importScripts("lib/doh.js", "lib/rdap.js", "lib/trustScore.js", "lib/levenshtein.js", "lib/confusables.js", "lib/linkAnalysis.js", "lib/attachmentAnalysis.js");

const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

async function getCached(key) {
  const result = await chrome.storage.local.get(key);
  const entry = result[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) return null;
  return entry.value;
}

async function setCached(key, value) {
  await chrome.storage.local.set({ [key]: { value, ts: Date.now() } });
}

async function getSenderFirstSeenDays(email) {
  const key = "senderFirstSeen";
  const { senderFirstSeen = {} } = await chrome.storage.local.get(key);
  const lower = (email || "").toLowerCase();
  const now = Date.now();
  if (!senderFirstSeen[lower]) {
    senderFirstSeen[lower] = now;
    await chrome.storage.local.set({ [key]: senderFirstSeen });
    return 0;
  }
  return Math.floor((now - senderFirstSeen[lower]) / (1000 * 60 * 60 * 24));
}

async function scoreSender({ senderEmail, senderAddressUnavailable, isKnownContact, contentText, nativeSpamFlag, links, attachments, isLikelyOtp, forceFresh }) {
  const domain = senderEmail.split("@")[1]?.toLowerCase() || "";
  const senderFirstSeenDays = await getSenderFirstSeenDays(senderEmail);
  const attachmentSignals = analyzeAttachments(attachments);

  if (senderAddressUnavailable || !domain) {
    const linkDeps = isLikelyOtp ? { skipDomainAge: true } : (forceFresh ? {} : { getCached, setCached });
    const linkSignals = await analyzeLinks(links, linkDeps);
    return computeTrustScore({
      isKnownContact: false,
      senderAddressUnavailable: true,
      dkimSpfPass: null,
      domainAgeDays: null,
      dmarc: null,
      contentText,
      linkSignals,
      nativeSpamFlag,
      attachmentSignals,
      senderFirstSeenDays,
      provisional: false
    });
  }

  // Trusted contacts skip sender-reputation lookups, but message-level
  // content/link/attachment checks still run. Accounts in an address book
  // can be compromised, so trust must not be a complete security bypass.
  if (isKnownContact) {
    const linkDeps = isLikelyOtp ? { skipDomainAge: true } : (forceFresh ? {} : { getCached, setCached });
    const linkSignals = await analyzeLinks(links, linkDeps);
    return computeTrustScore({
      isKnownContact: true,
      dkimSpfPass: null,
      domainAgeDays: null,
      dmarc: null,
      contentText,
      linkSignals,
      nativeSpamFlag,
      attachmentSignals,
      senderFirstSeenDays,
      provisional: false
    });
  }

  // nativeSpamFlag intentionally no longer short-circuits here — Gmail/
  // Outlook's own spam label is folded into computeTrustScore() as one
  // minor-weight signal (SCORE_WEIGHTS.NATIVE_SPAM_FLAG) so every membrane
  // below (SPF, domain age, typosquat, link analysis) still runs and the
  // final score is evidence-based rather than a pass-through of the
  // platform's own classification.
  const cacheKey = `domain:${domain}`;
  // Issue #1 fix: explicit user-triggered scans (button click, popup Scan
  // tab) set forceFresh=true, which skips the cache read entirely so a
  // "Rescan" always performs a real fresh lookup rather than replaying a
  // possibly-hours-old cached result with no visible difference.
  let cached = forceFresh ? null : await getCached(cacheKey);

  let dkimSpfPass, domainAgeDays, typosquat, brandImpersonation, dmarc;
  if (cached) {
    ({ dkimSpfPass, domainAgeDays, typosquat, brandImpersonation, dmarc } = cached);
    // Older cache entries (written before this field existed) won't have
    // brandImpersonation — compute it fresh rather than treating it as "no match".
    if (!brandImpersonation) brandImpersonation = checkBrandImpersonation(domain);
    if (!dmarc) dmarc = await checkDmarcRecord(domain);
  } else if (isLikelyOtp) {
    // OTP fast-lane: skip the RDAP call (typically the slowest lookup in the
    // pipeline) entirely. Still check SPF/DMARC (fast DoH) and
    // typosquat/impersonation (local/instant).
    [dkimSpfPass, dmarc] = await Promise.all([checkSpfRecord(domain), checkDmarcRecord(domain)]);
    domainAgeDays = null; // intentionally unknown, not "unavailable due to failure"
    typosquat = checkTyposquat(domain);
    brandImpersonation = checkBrandImpersonation(domain);
    // Deliberately not cached under the normal key — a full (non-OTP) scan of
    // this same domain later should still get a real domain-age lookup.
  } else {
    [dkimSpfPass, domainAgeDays, dmarc] = await Promise.all([
      checkSpfRecord(domain),
      checkDomainAge(domain),
      checkDmarcRecord(domain)
    ]);
    typosquat = checkTyposquat(domain);
    brandImpersonation = checkBrandImpersonation(domain);
    await setCached(cacheKey, { dkimSpfPass, domainAgeDays, typosquat, brandImpersonation, dmarc });
  }

  // OTP fast-lane also skips link-domain-age RDAP calls, but still runs the
  // free local checks (IP-literal, shortener, anchor-mismatch, typosquat,
  // impersonation, userinfo trick, punycode, suspicious TLD, subdomain depth).
  // forceFresh also bypasses the per-link domain-age cache for the same reason.
  const linkDeps = isLikelyOtp ? { skipDomainAge: true } : (forceFresh ? {} : { getCached, setCached });
  const linkSignals = await analyzeLinks(links, linkDeps);

  return computeTrustScore({
    isKnownContact: false, dkimSpfPass, domainAgeDays, typosquat, brandImpersonation, contentText, linkSignals, nativeSpamFlag,
    dmarc, attachmentSignals, senderFirstSeenDays,
    provisional: isLikelyOtp && domainAgeDays === null
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SCORE_SENDER") {
    const startedAt = performance.now();
    scoreSender(message.payload)
      .then(result => {
        result.scanDurationMs = Math.max(0, Math.round(performance.now() - startedAt));
        result.scanCoverage = message.payload.senderAddressUnavailable
          ? {
              mode: "partial",
              completed: ["Message content", "Links", "Attachment filenames"],
              unavailable: ["Sender identity", "SPF/DMARC posture", "Sender-domain age"]
            }
          : {
              mode: message.payload.isKnownContact ? "trusted" : "full",
              completed: message.payload.isKnownContact
                ? ["Trusted sender identity", "Message content", "Links", "Attachment filenames"]
                : ["Sender identity", "SPF/DMARC posture", "Sender-domain age", "Message content", "Links", "Attachment filenames"],
              unavailable: []
            };
        sendResponse({ ok: true, result });
      })
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true; // keep the message channel open for the async response
  }
});

// Re-trigger housekeeping periodically instead of relying on a persistent worker
chrome.alarms.create("cache-cleanup", { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "cache-cleanup") return;
  const all = await chrome.storage.local.get(null);
  const expiredKeys = Object.entries(all)
    .filter(([, v]) => v && v.ts && Date.now() - v.ts > CACHE_TTL_MS)
    .map(([k]) => k);
  if (expiredKeys.length) await chrome.storage.local.remove(expiredKeys);
});
