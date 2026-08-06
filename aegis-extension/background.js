/**
 * Background service worker (Manifest V3).
 *
 * v0.6: OTP fast-lane (issue #1) — when content.js detects likely OTP/
 * verification-code content, it sets isLikelyOtp=true in the payload. This
 * skips the RDAP domain-age lookup (the slowest, most failure-prone call in
 * the whole pipeline) entirely, since a time-sensitive code shouldn't sit
 * waiting on a slow WHOIS-style lookup. SPF is still checked (Cloudflare's
 * DoH is fast and cheap) so OTP mail isn't scored blind on authenticity.
 *
 * v0.8 (A.E.G.I.S.): SPF + DMARC + sender domain age + link analysis (which
 * itself now includes RDAP domain-age AND the live redirect/HTTPS check)
 * all run together in one Promise.all instead of sequential awaits, so the
 * whole membrane pipeline for one email is bounded by its single slowest
 * lookup rather than the sum of all of them.
 */
importScripts(
  "lib/levenshtein.js", "lib/confusables.js", "lib/doh.js", "lib/rdap.js",
  "lib/urlAnalysis.js", "lib/urlLive.js", "lib/trustScore.js", "lib/linkAnalysis.js"
);

var CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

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

async function scoreSender({ senderEmail, isKnownContact, contentText, nativeSpamFlag, links, isLikelyOtp, forceFresh }) {
  const domain = senderEmail.split("@")[1]?.toLowerCase() || "";

  if (isKnownContact) {
    return computeTrustScore({ isKnownContact: true });
  }

  // v0.8 fix: Gmail/Outlook's own spam classification used to short-circuit
  // the whole pipeline (score=5, QUARANTINE, nothing else evaluated). It's
  // now just one more signal fed into computeTrustScore alongside SPF,
  // DMARC, domain age, typosquat, content, and link analysis — all of which
  // still run — so the platform's classification carries minimal, not
  // total, weight in the final evidence-based score. See lib/trustScore.js.

  const cacheKey = `domain:${domain}`;
  // Issue #1 fix: explicit user-triggered scans (button click, popup Scan
  // tab) set forceFresh=true, which skips the cache read entirely so a
  // "Rescan" always performs a real fresh lookup rather than replaying a
  // possibly-hours-old cached result with no visible difference.
  let cached = forceFresh ? null : await getCached(cacheKey);

  let dkimSpfPass, dmarcPass, domainAgeDays, typosquat, linkSignals;

  // OTP fast-lane also skips link-domain-age RDAP + live-URL calls, but
  // still runs the free local link checks (IP-literal, shortener, anchor-
  // mismatch, typosquat, HTTPS, suspicious TLD/params, brand-in-path).
  // forceFresh also bypasses the per-link domain-age cache for the same reason.
  const linkDeps = isLikelyOtp ? { skipDomainAge: true } : (forceFresh ? {} : { getCached, setCached });

  if (cached) {
    ({ dkimSpfPass, dmarcPass, domainAgeDays, typosquat } = cached);
    linkSignals = await analyzeLinks(links, linkDeps);
  } else if (isLikelyOtp) {
    // OTP fast-lane: skip the RDAP call (typically the slowest lookup in the
    // pipeline) entirely. Still check SPF/DMARC (fast) and run link analysis
    // (with its own network calls skipped) — all in parallel.
    typosquat = checkTyposquat(domain);
    domainAgeDays = null; // intentionally unknown, not "unavailable due to failure"
    [dkimSpfPass, dmarcPass, linkSignals] = await Promise.all([
      checkSpfRecord(domain),
      checkDmarcRecord(domain),
      analyzeLinks(links, linkDeps)
    ]);
    // Deliberately not cached under the normal key — a full (non-OTP) scan of
    // this same domain later should still get a real domain-age lookup.
  } else {
    typosquat = checkTyposquat(domain);
    // All membranes for this email — sender authentication (SPF/DMARC),
    // sender domain age, and full link analysis (including link domain age
    // and the live redirect/HTTPS check) — run together in one Promise.all
    // rather than sequentially, so total scan time is bounded by the
    // slowest single lookup.
    [dkimSpfPass, dmarcPass, domainAgeDays, linkSignals] = await Promise.all([
      checkSpfRecord(domain),
      checkDmarcRecord(domain),
      checkDomainAge(domain),
      analyzeLinks(links, linkDeps)
    ]);
    await setCached(cacheKey, { dkimSpfPass, dmarcPass, domainAgeDays, typosquat });
  }

  return computeTrustScore({
    isKnownContact: false, dkimSpfPass, dmarcPass, domainAgeDays, typosquat, contentText, linkSignals,
    nativeSpamFlag,
    provisional: isLikelyOtp && domainAgeDays === null
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SCORE_SENDER") {
    scoreSender(message.payload)
      .then(result => sendResponse({ ok: true, result }))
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
