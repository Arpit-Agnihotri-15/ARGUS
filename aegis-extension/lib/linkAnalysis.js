/**
 * Link Reputation Analysis (feeds the Trust Score Engine's "links" category)
 *
 * v0.10 — "strengthen URL analysis" round:
 * Checks now performed per email, split into two tiers:
 *
 * Local / free (every link, every scan, no network):
 * 1. IP-literal URLs (IPv4 and IPv6)  — href host is a raw IP instead of a domain
 * 2. Non-HTTPS scheme                  — plain http:// links
 * 3. URL shorteners                    — known shortener domains that hide the real target
 * 4. Anchor-text mismatch              — visible link text names one domain, href goes elsewhere
 * 5. Link-domain typosquat/homograph   — reuses the Levenshtein/confusables skeleton check
 * 6. Mixed-script domain               — Latin mixed with Cyrillic/Greek, independent of any
 *    specific brand match (lib/urlDeepScan.js)
 * 7. Punycode domain                   — xn-- labels, often paired with #6
 * 8. Brand impersonation substring     — real brand name literally present in a subdomain/label
 *    on a domain that isn't actually that brand's (lib/urlDeepScan.js)
 * 9. Suspicious URL structure          — embedded userinfo/credentials, unusually deep subdomain
 *    chains, open-redirect-style parameters (lib/urlDeepScan.js)
 * 10. Risky download extension         — .exe/.scr/.js/.apk/etc. at the end of the path
 *
 * Network, capped + cached (a handful of unique link domains per email):
 * 11. Link-domain age                  — reuses RDAP, same as Membrane 3
 * 12. Blacklist / threat intelligence  — Cloudflare malware-blocking DoH resolver (lib/threatIntel.js)
 * 13. Live reachability + HTTPS/TLS validity + redirect destination + malicious-download
 *     sniffing via Content-Type/Content-Disposition (lib/threatIntel.js)
 */

const SHORTENER_DOMAINS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly",
  "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at",
  "rb.gy", "tiny.cc", "s.id", "v.gd", "shrtco.de", "chilp.it", "clck.ru"
]);
const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6_LITERAL_REGEX = /^\[[0-9a-f:]+\]$/i;
const MAX_NETWORK_CHECKS = 5; // shared cap across domain-age / blacklist / live-reachability calls per email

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

function isIpHost(hostname) {
  return IPV4_REGEX.test(hostname) || IPV6_LITERAL_REGEX.test(hostname);
}

/**
 * deps = {
 *   getCached, setCached           — background.js's storage-backed cache helpers,
 *                                    reused here under a "linkAge:"/"linkIntel:" key
 *                                    namespace so link lookups never collide with the
 *                                    sender-domain cache entries.
 *   skipDomainAge: boolean         — OTP fast-lane: skip *all* network checks entirely
 *                                    (domain age, blacklist, live-reachability) — a
 *                                    time-sensitive code shouldn't wait on any of them.
 *   checkBlacklistFn, checkUrlLiveFn — injected from lib/threatIntel.js via background.js,
 *                                    so this file stays network-call-agnostic/testable
 *                                    (same DI pattern already used for getCached/setCached).
 * }
 */
async function analyzeLinks(links, deps = {}) {
  const result = {
    ipLiteralCount: 0,
    insecureSchemeCount: 0,
    shortenerCount: 0,
    anchorMismatchCount: 0,
    typosquatDomains: [],
    youngDomains: [],
    mixedScriptDomains: [],
    punycodeDomains: [],
    brandImpersonationDomains: [],
    suspiciousStructureFindings: [],
    maliciousExtensionLinks: [],
    blacklistedDomains: [],
    unreachableOrInvalidTls: [],
    redirectedDomains: [],
    liveDownloadLinks: [],
    linksScanned: links ? links.length : 0
  };
  if (!links || links.length === 0) return result;

  const uniqueHostnames = new Set();

  for (const link of links) {
    const hostname = extractHostname(link.href);
    if (!hostname) continue;
    uniqueHostnames.add(hostname);

    if (isIpHost(hostname)) result.ipLiteralCount++;
    if (SHORTENER_DOMAINS.has(hostname)) result.shortenerCount++;
    if (link.href.toLowerCase().startsWith("http://")) result.insecureSchemeCount++;

    const textDomain = extractDomainFromText(link.text);
    if (textDomain && textDomain !== hostname && !hostname.endsWith(`.${textDomain}`) && hostname !== textDomain) {
      result.anchorMismatchCount++;
    }

    const structureFlags = checkSuspiciousStructure(link.href);
    for (const flag of structureFlags) {
      result.suspiciousStructureFindings.push({ href: link.href, flag });
    }

    const riskyExt = checkMaliciousDownloadExtension(link.href);
    if (riskyExt) {
      result.maliciousExtensionLinks.push({ href: link.href, extension: riskyExt });
    }
  }

  // Homograph / punycode / brand-impersonation / typosquat checks are pure/
  // local — cheap enough to run for every unique hostname, every scan.
  for (const hostname of uniqueHostnames) {
    if (hasMixedScript(hostname)) result.mixedScriptDomains.push(hostname);
    if (isPunycode(hostname)) result.punycodeDomains.push(hostname);

    const impersonated = checkBrandImpersonationSubstring(hostname, PROTECTED_BRAND_DOMAINS);
    if (impersonated) result.brandImpersonationDomains.push({ domain: hostname, brand: impersonated });

    if (!isIpHost(hostname)) {
      const match = checkTyposquat(hostname);
      if (match.score >= 0.82) {
        result.typosquatDomains.push({ domain: hostname, brand: match.brand, score: match.score });
      }
    }
  }

  // OTP fast-lane (issue #1): skip every network check for link domains
  // entirely — a time-sensitive code shouldn't wait on WHOIS-style lookups,
  // blacklist DNS, or live reachability checks. All local checks above
  // still ran.
  if (deps.skipDomainAge) return result;

  const candidates = Array.from(uniqueHostnames)
    .filter(h => !SHORTENER_DOMAINS.has(h) && !isIpHost(h))
    .slice(0, MAX_NETWORK_CHECKS);

  // Domain age, blacklist status, and live reachability/HTTPS/redirect
  // checks all run together (per domain, and across domains) rather than
  // waiting on one another — same "run in parallel" principle applied at
  // this layer as background.js applies to email vs. URL analysis overall.
  await Promise.all(candidates.map(async (hostname) => {
    const ageCacheKey = `linkAge:${hostname}`;
    const intelCacheKey = `linkIntel:${hostname}`;

    const agePromise = (async () => {
      let ageDays = deps.getCached ? await deps.getCached(ageCacheKey) : null;
      if (ageDays === null || ageDays === undefined) {
        ageDays = await checkDomainAge(hostname);
        if (deps.setCached) await deps.setCached(ageCacheKey, ageDays);
      }
      if (typeof ageDays === "number" && ageDays < 30) {
        result.youngDomains.push({ domain: hostname, ageDays });
      }
    })();

    const intelPromise = (async () => {
      if (!deps.checkBlacklistFn && !deps.checkUrlLiveFn) return;
      let cached = deps.getCached ? await deps.getCached(intelCacheKey) : null;
      let blacklisted = cached ? cached.blacklisted : null;
      let live = cached ? cached.live : null;

      const lookups = [];
      if (blacklisted === null || blacklisted === undefined) {
        if (deps.checkBlacklistFn) lookups.push(deps.checkBlacklistFn(hostname).then(v => { blacklisted = v; }));
      }
      const linkForHost = links.find(l => extractHostname(l.href) === hostname);
      if ((live === null || live === undefined) && linkForHost && deps.checkUrlLiveFn) {
        lookups.push(deps.checkUrlLiveFn(linkForHost.href).then(v => { live = v; }));
      }
      if (lookups.length > 0) await Promise.all(lookups);
      if (deps.setCached) await deps.setCached(intelCacheKey, { blacklisted, live });

      if (blacklisted === true) result.blacklistedDomains.push(hostname);
      if (live && live.reachable === false) result.unreachableOrInvalidTls.push({ domain: hostname, error: live.error || "unknown" });
      if (live && live.redirectedToDifferentHost) result.redirectedDomains.push({ domain: hostname, finalUrl: live.finalUrl });
      if (live && live.downloadContentType) result.liveDownloadLinks.push({ domain: hostname, contentType: live.downloadContentType });
    })();

    await Promise.all([agePromise, intelPromise]);
  }));

  return result;
}

if (typeof module !== "undefined") {
  if (typeof checkTyposquat === "undefined") {
    var { checkTyposquat, PROTECTED_BRAND_DOMAINS } = require("./confusables.js");
  }
  if (typeof checkDomainAge === "undefined") {
    var { checkDomainAge } = require("./rdap.js");
  }
  if (typeof hasMixedScript === "undefined") {
    var {
      hasMixedScript, isPunycode, checkBrandImpersonationSubstring,
      checkSuspiciousStructure, checkMaliciousDownloadExtension
    } = require("./urlDeepScan.js");
  }
  module.exports = { analyzeLinks, extractHostname, extractDomainFromText, SHORTENER_DOMAINS, IPV4_REGEX, IPV6_LITERAL_REGEX };
}
