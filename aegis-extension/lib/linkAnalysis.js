/**
 * Link Reputation Analysis (feeds the Trust Score Engine's "links" category)
 *
 * Checks performed per email, from the extracted {href, text} pairs the
 * content script already has in the DOM, plus (v0.8) deeper local URL
 * heuristics and an optional live-reachability check:
 *
 * 1. IP-literal URLs        — href host is a raw IP instead of a domain
 * 2. URL shorteners          — known shortener domains that hide the real target
 * 3. Anchor-text mismatch    — visible link text names one domain, href goes elsewhere
 * 4. Link-domain typosquat/  — reuses the same Levenshtein/homoglyph check as sender
 *    homograph attack          domains (lib/confusables.js)
 * 5. Link-domain age         — reuses RDAP (Membrane 3), capped to a few unique domains
 *    per email so a newsletter with 20 links to the same domain doesn't cost 20 lookups.
 * 6. Insecure transport      — plain http:// instead of https://
 * 7. Suspicious TLD          — TLD disproportionately used in abuse campaigns
 * 8. Suspicious parameters   — open-redirect-style query params (?url=, ?next=, ...)
 * 9. Malicious download ext  — .exe/.scr/.apk/etc. offered directly from the link
 * 10. Brand impersonation    — a protected brand name stuffed into an unrelated domain/path
 * 11. Live redirect check    — background-only: follows the link and reports whether it
 *     lands on http instead of https, or redirects to an entirely different domain
 *     (Membrane 5, lib/urlLive.js) — capped the same way as domain-age lookups.
 *
 * All network-backed checks (5 and 11) are capped and run in parallel with each other
 * and with the sender-level SPF/DMARC/RDAP checks in background.js, so total scan time
 * is bounded by the slowest single lookup rather than the sum of all of them.
 */

var SHORTENER_DOMAINS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly",
  "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at",
  "tiny.cc", "rb.gy", "shrtco.de", "s.id", "v.gd", "lnkd.in", "qr.ae"
]);
var IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;
var MAX_DOMAIN_AGE_CHECKS = 5; // cap network calls per email
var MAX_LIVE_CHECKS = 3; // live redirect/HTTPS follow is the priciest check — cap tighter

function extractHostname(href) {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch (e) {
    return null;
  }
}

function extractDomainFromText(text) {
  const match = (text || "").match(/([a-z0-9-]+\.)+[a-z]{2,}/i);
  return match ? match[0].toLowerCase() : null;
}

/**
 * deps = { getCached, setCached, skipDomainAge, skipLiveCheck } —
 * background.js's storage-backed cache helpers, reused here under a
 * separate "linkAge:" key namespace so link-domain lookups never collide
 * with the sender-domain cache entries.
 */
async function analyzeLinks(links, deps = {}) {
  const result = {
    ipLiteralCount: 0,
    shortenerCount: 0,
    anchorMismatchCount: 0,
    typosquatDomains: [],
    youngDomains: [],
    insecureHttpCount: 0,
    suspiciousTldCount: 0,
    suspiciousParamCount: 0,
    maliciousDownloadCount: 0,
    brandImpersonationDomains: [],
    insecureRedirectDomains: [],
    crossDomainRedirects: [],
    linksScanned: links ? links.length : 0
  };
  if (!links || links.length === 0) return result;

  const uniqueHostnames = new Set();
  const protectedBrands = (typeof PROTECTED_BRAND_DOMAINS !== "undefined") ? PROTECTED_BRAND_DOMAINS : [];
  const flaggedBrandDomains = new Set();

  for (const link of links) {
    const hostname = extractHostname(link.href);
    if (!hostname) continue;
    uniqueHostnames.add(hostname);

    if (IPV4_REGEX.test(hostname)) result.ipLiteralCount++;
    if (SHORTENER_DOMAINS.has(hostname)) result.shortenerCount++;

    const textDomain = extractDomainFromText(link.text);
    if (textDomain && textDomain !== hostname && !hostname.endsWith(`.${textDomain}`) && hostname !== textDomain) {
      result.anchorMismatchCount++;
    }

    // Deeper local URL heuristics (Membrane 4) — HTTPS, suspicious TLD,
    // open-redirect params, malicious download extensions, brand-in-path.
    if (typeof analyzeUrlLocal === "function") {
      const local = analyzeUrlLocal(link, protectedBrands);
      if (local.isInsecureHttp) result.insecureHttpCount++;
      if (local.isSuspiciousTld) result.suspiciousTldCount++;
      if (local.hasRedirectParam) result.suspiciousParamCount++;
      if (local.hasMaliciousDownloadExt) result.maliciousDownloadCount++;
      if (local.brandImpersonation && !flaggedBrandDomains.has(hostname)) {
        flaggedBrandDomains.add(hostname);
        result.brandImpersonationDomains.push({ domain: hostname, brand: local.brandImpersonation.brand });
      }
    }
  }

  // Typosquat/homograph check is pure/local — cheap enough to run for every unique hostname
  for (const hostname of uniqueHostnames) {
    const match = checkTyposquat(hostname);
    if (match.score >= 0.82) {
      result.typosquatDomains.push({ domain: hostname, brand: match.brand, score: match.score });
    }
  }

  // OTP fast-lane (issue #1): skip RDAP/live-check for link domains entirely
  // — a time-sensitive code shouldn't wait on WHOIS-style lookups. Every
  // local check above still ran.
  if (deps.skipDomainAge) return result;

  // Network calls are capped and run together (domain-age RDAP + live
  // redirect/HTTPS follow) so total link-scan time is bounded by the
  // slowest single lookup, not the sum of all of them.
  const ageCandidates = Array.from(uniqueHostnames)
    .filter(h => !SHORTENER_DOMAINS.has(h) && !IPV4_REGEX.test(h))
    .slice(0, MAX_DOMAIN_AGE_CHECKS);

  const liveCandidates = deps.skipLiveCheck ? [] : links
    .filter(l => {
      const h = extractHostname(l.href);
      return h && !IPV4_REGEX.test(h);
    })
    .slice(0, MAX_LIVE_CHECKS);

  await Promise.all([
    ...ageCandidates.map(async (hostname) => {
      const cacheKey = `linkAge:${hostname}`;
      let ageDays = deps.getCached ? await deps.getCached(cacheKey) : null;
      if (ageDays === null || ageDays === undefined) {
        ageDays = await checkDomainAge(hostname);
        if (deps.setCached) await deps.setCached(cacheKey, ageDays);
      }
      if (typeof ageDays === "number" && ageDays < 30) {
        result.youngDomains.push({ domain: hostname, ageDays });
      }
    }),
    ...liveCandidates.map(async (link) => {
      if (typeof checkUrlLive !== "function") return;
      const live = await checkUrlLive(link.href);
      if (!live || !live.reachable) return; // unreachable is neutral, never a confirmed fail
      const hostname = extractHostname(link.href);
      if (live.finalIsHttp) result.insecureRedirectDomains.push({ domain: hostname, finalUrl: live.finalUrl });
      if (live.redirectedToDifferentDomain) result.crossDomainRedirects.push({ domain: hostname, finalUrl: live.finalUrl });
    })
  ]);

  return result;
}

if (typeof module !== "undefined") {
  if (typeof checkTyposquat === "undefined") {
    var { checkTyposquat, PROTECTED_BRAND_DOMAINS } = require("./confusables.js");
  }
  if (typeof checkDomainAge === "undefined") {
    var { checkDomainAge } = require("./rdap.js");
  }
  if (typeof analyzeUrlLocal === "undefined") {
    var { analyzeUrlLocal } = require("./urlAnalysis.js");
  }
  if (typeof checkUrlLive === "undefined") {
    var { checkUrlLive } = require("./urlLive.js");
  }
  module.exports = { analyzeLinks, extractHostname, extractDomainFromText, SHORTENER_DOMAINS, IPV4_REGEX };
}
