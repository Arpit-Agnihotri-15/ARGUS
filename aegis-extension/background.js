/**
 * Background service worker (Manifest V3).
 *
 * MV3 workers are non-persistent and idle-terminate after ~30s, so this
 * file avoids relying on any long-lived in-memory state. All lookups are
 * cached in chrome.storage.local (IndexedDB-backed) so a re-triggered
 * worker doesn't repeat a DoH/RDAP call for the same domain within the
 * cache window.
 */
importScripts("lib/doh.js", "lib/rdap.js", "lib/trustScore.js", "lib/levenshtein.js", "lib/confusables.js");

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

async function scoreSender({ senderEmail, isKnownContact, contentText, nativeSpamFlag }) {
  const domain = senderEmail.split("@")[1]?.toLowerCase() || "";

  if (isKnownContact) {
    return computeTrustScore({ isKnownContact: true });
  }

  // Native spam override short-circuits before any network lookups —
  // no need to spend a DoH/RDAP round trip on something already flagged.
  if (nativeSpamFlag) {
    return computeTrustScore({ isKnownContact: false, nativeSpamFlag: true });
  }

  const cacheKey = `domain:${domain}`;
  let cached = await getCached(cacheKey);

  let dkimSpfPass, domainAgeDays, typosquat;
  if (cached) {
    ({ dkimSpfPass, domainAgeDays, typosquat } = cached);
  } else {
    [dkimSpfPass, domainAgeDays] = await Promise.all([
      checkSpfRecord(domain),
      checkDomainAge(domain)
    ]);
    typosquat = checkTyposquat(domain);
    await setCached(cacheKey, { dkimSpfPass, domainAgeDays, typosquat });
  }

  // contentText is per-email, not per-domain — always scored fresh, never cached.
  return computeTrustScore({ isKnownContact: false, dkimSpfPass, domainAgeDays, typosquat, contentText });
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
