/**
 * Background service worker (Manifest V3).
 *
 * v0.10 (round-7): "strengthen URL analysis" — analyzeLinks() (lib/linkAnalysis.js)
 * now also runs the local structural checks in lib/urlDeepScan.js (homograph/
 * mixed-script, punycode, brand-impersonation substring, suspicious URL
 * structure, risky download extensions) plus two network checks from
 * lib/threatIntel.js: a blacklist/threat-intelligence DNS check and a live
 * HEAD-only reachability/HTTPS-validity/redirect check against the link's
 * own destination. The latter two are injected here as `checkBlacklistFn`/
 * `checkUrlLiveFn` so linkAnalysis.js itself stays network-call-agnostic
 * (same DI pattern as getCached/setCached). See lib/threatIntel.js for the
 * privacy/permission notes on the live-reachability check specifically —
 * it's the one check in the pipeline that contacts the link's own server.
 *
 * v0.9 (round-6 fix): two changes to scoreSender():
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
importScripts(
  "lib/doh.js", "lib/rdap.js", "lib/trustScore.js", "lib/levenshtein.js",
  "lib/confusables.js", "lib/urlDeepScan.js", "lib/threatIntel.js", "lib/linkAnalysis.js"
);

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

async function scoreSender({ senderEmail, isKnownContact, contentText, nativeSpamFlag, links, isLikelyOtp, forceFresh }) {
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

  // OTP fast-lane also skips ALL link-level network checks (domain-age,
  // blacklist, live-reachability) — a time-sensitive code shouldn't wait on
  // any of them. Still runs every local/free link check (IP-literal,
  // shortener, anchor-mismatch, typosquat, homograph, brand impersonation,
  // suspicious structure, risky extensions).
  //
  // forceFresh (explicit rescans) omits getCached/setCached so link-level
  // domain-age/blacklist/live-reachability results are re-checked fresh too,
  // same as the sender-domain cache above.
  const linkDeps = isLikelyOtp
    ? { skipDomainAge: true }
    : {
        ...(forceFresh ? {} : { getCached, setCached }),
        checkBlacklistFn: checkBlacklist,
        checkUrlLiveFn: checkUrlLive
      };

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
    // reputation/age/blacklist/live-reachability) run concurrently — they're
    // independent lookups, so there's no reason for one to wait on the other.
    [dkimSpfPass, domainAgeDays, linkSignals] = await Promise.all([
      checkSpfRecord(domain),
      checkDomainAge(domain),
      analyzeLinks(links, linkDeps)
    ]);
    typosquat = checkTyposquat(domain);
    await setCached(cacheKey, { dkimSpfPass, domainAgeDays, typosquat });
  }

  return computeTrustScore({
    isKnownContact: false, dkimSpfPass, domainAgeDays, typosquat, contentText, linkSignals,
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
