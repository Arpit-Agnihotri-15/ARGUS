/**
 * Background service worker (Manifest V3).
 *
 * v0.12 (round-10): scoreSender() now also accepts `attachments` (filenames
 * extracted from Gmail's download_url DOM attribute by content.js) and runs
 * them through analyzeAttachments() from lib/linkAnalysis.js, feeding an
 * `attachmentSignals` object into computeTrustScore() alongside the
 * existing linkSignals — same evidence-based-scoring pattern, one more
 * membrane. See lib/linkAnalysis.js and lib/trustScore.js for the actual
 * risk logic; this file just wires the new field through.
 *
 * v0.10 (round-7 fix): no changes to scoreSender()'s own logic — it already
 * ran email analysis (SPF/domain age) and URL/link analysis concurrently as
 * of v0.9 (see below). This round's work is entirely inside
 * analyzeLinks()/lib/linkAnalysis.js, which now performs a broader set of
 * URL checks (HTTPS, homograph/punycode, suspicious TLDs, brand
 * impersonation, redirect params, malicious downloads, blacklist hook) that
 * flow into the same computeTrustScore() call below, unchanged.
 *
 * v0.9 (round-6 fix): two changes to scoreSender():
 *
 * 1. Gmail/Outlook's native spam flag no longer short-circuits the pipeline.
 *    Previously `nativeSpamFlag` returned immediately with a fixed score of 5
 *    and skipped SPF, domain age, typosquat, content, and link analysis
 *    entirely — the "trust score" was really just relabeling the platform's
 *    own Spam/Not-Spam bit. It's now passed through to computeTrustScore()
 *    like every other signal, where it carries a deliberately small weight
 *    (see lib/trustScore.js). The full evidence-based pipeline always runs.
 * 2. Email analysis (SPF + domain age) and URL/link analysis now run
 *    concurrently via a single Promise.all instead of link analysis waiting
 *    for the sender-domain checks to finish first — same total signals,
 *    lower latency, satisfying the "run together, in parallel" requirement.
 *
 * v0.6: OTP fast-lane (issue #1) — when content.js detects likely OTP/
 * verification-code content, it sets isLikelyOtp=true in the payload. This
 * skips the RDAP domain-age lookup (the slowest, most failure-prone call in
 * the whole pipeline) entirely, since a time-sensitive code shouldn't sit
 * waiting on a slow WHOIS-style lookup. SPF is still checked (Cloudflare's
 * DoH is fast and cheap) so OTP mail isn't scored blind on authenticity.
 */
importScripts("lib/doh.js", "lib/rdap.js", "lib/trustScore.js", "lib/levenshtein.js", "lib/confusables.js", "lib/linkAnalysis.js");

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

async function scoreSender({ senderEmail, isKnownContact, contentText, nativeSpamFlag, links, attachments, isLikelyOtp, forceFresh }) {
  const domain = senderEmail.split("@")[1]?.toLowerCase() || "";

  if (isKnownContact) {
    return computeTrustScore({ isKnownContact: true });
  }

  const cacheKey = `domain:${domain}`;
  // Issue #1 fix: explicit user-triggered scans (button click, popup Scan
  // tab) set forceFresh=true, which skips the cache read entirely so a
  // "Rescan" always performs a real fresh lookup rather than replaying a
  // possibly-hours-old cached result with no visible difference.
  let cached = forceFresh ? null : await getCached(cacheKey);

  // OTP fast-lane also skips link-domain-age RDAP calls, but still runs the
  // free local checks (IP-literal, shortener, anchor-mismatch, typosquat).
  // forceFresh also bypasses the per-link domain-age cache for the same reason.
  const linkDeps = isLikelyOtp ? { skipDomainAge: true } : (forceFresh ? {} : { getCached, setCached });

  let dkimSpfPass, domainAgeDays, typosquat, linkSignals;

  if (cached) {
    ({ dkimSpfPass, domainAgeDays, typosquat } = cached);
    linkSignals = await analyzeLinks(links, linkDeps);
  } else if (isLikelyOtp) {
    // OTP fast-lane: skip the RDAP call (typically the slowest lookup in the
    // pipeline) entirely. Still check SPF (fast, run alongside URL/link
    // analysis) and typosquat (local/instant).
    [dkimSpfPass, linkSignals] = await Promise.all([
      checkSpfRecord(domain),
      analyzeLinks(links, linkDeps)
    ]);
    domainAgeDays = null; // intentionally unknown, not "unavailable due to failure"
    typosquat = checkTyposquat(domain);
    // Deliberately not cached under the normal key — a full (non-OTP) scan of
    // this same domain later should still get a real domain-age lookup.
  } else {
    // Email analysis (SPF + sender domain age) and URL analysis (link
    // reputation/age) run concurrently — they're independent lookups, so
    // there's no reason for one to wait on the other.
    [dkimSpfPass, domainAgeDays, linkSignals] = await Promise.all([
      checkSpfRecord(domain),
      checkDomainAge(domain),
      analyzeLinks(links, linkDeps)
    ]);
    typosquat = checkTyposquat(domain);
    await setCached(cacheKey, { dkimSpfPass, domainAgeDays, typosquat });
  }

  // Round-10 addition: attachment filename risk check — see
  // lib/linkAnalysis.js's analyzeAttachments() for what this actually
  // checks (extension/double-extension heuristics on the filename, not a
  // scan of the attachment's actual bytes).
  const attachmentSignals = analyzeAttachments(attachments);

  return computeTrustScore({
    isKnownContact: false, dkimSpfPass, domainAgeDays, typosquat, contentText, linkSignals,
    attachmentSignals,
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
