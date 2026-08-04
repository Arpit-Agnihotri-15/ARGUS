/**
 * Link Reputation Analysis (feeds the Trust Score Engine's "links" category)
 *
 * Checks performed per email, entirely from the extracted {href, text} pairs
 * the content script already has in the DOM — no extra permissions needed:
 *
 * 1. IP-literal URLs      — href host is a raw IP instead of a domain
 * 2. URL shorteners        — known shortener domains that hide the real target
 * 3. Anchor-text mismatch  — visible link text names one domain, href goes elsewhere
 * 4. Link-domain typosquat — reuses the same Levenshtein/homoglyph check as sender domains
 * 5. Link-domain age       — reuses RDAP, same as Membrane 3, capped to a few unique domains
 *    per email so a newsletter with 20 links to the same domain doesn't cost 20 lookups.
 */

const SHORTENER_DOMAINS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly",
  "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at"
]);
const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;
const MAX_DOMAIN_AGE_CHECKS = 5; // cap network calls per email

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
 * deps = { getCached, setCached } — background.js's storage-backed cache helpers,
 * reused here under a separate "linkAge:" key namespace so link-domain lookups
 * never collide with the sender-domain cache entries.
 */
async function analyzeLinks(links, deps = {}) {
  const result = {
    ipLiteralCount: 0,
    shortenerCount: 0,
    anchorMismatchCount: 0,
    typosquatDomains: [],
    youngDomains: [],
    linksScanned: links ? links.length : 0
  };
  if (!links || links.length === 0) return result;

  const uniqueHostnames = new Set();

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
  }

  // Typosquat check is pure/local — cheap enough to run for every unique hostname
  for (const hostname of uniqueHostnames) {
    const match = checkTyposquat(hostname);
    if (match.score >= 0.82) {
      result.typosquatDomains.push({ domain: hostname, brand: match.brand, score: match.score });
    }
  }

  // OTP fast-lane (issue #1): skip RDAP for link domains entirely — a
  // time-sensitive code shouldn't wait on WHOIS-style lookups. The IP/
  // shortener/anchor-mismatch/typosquat checks above still ran (all local).
  if (deps.skipDomainAge) return result;

  // Domain age is a network call — cap how many unique, non-shortener/non-IP domains we spend on
  const candidates = Array.from(uniqueHostnames)
    .filter(h => !SHORTENER_DOMAINS.has(h) && !IPV4_REGEX.test(h))
    .slice(0, MAX_DOMAIN_AGE_CHECKS);

  await Promise.all(candidates.map(async (hostname) => {
    const cacheKey = `linkAge:${hostname}`;
    let ageDays = deps.getCached ? await deps.getCached(cacheKey) : null;
    if (ageDays === null || ageDays === undefined) {
      ageDays = await checkDomainAge(hostname);
      if (deps.setCached) await deps.setCached(cacheKey, ageDays);
    }
    if (typeof ageDays === "number" && ageDays < 30) {
      result.youngDomains.push({ domain: hostname, ageDays });
    }
  }));

  return result;
}

if (typeof module !== "undefined") {
  if (typeof checkTyposquat === "undefined") {
    var { checkTyposquat } = require("./confusables.js");
  }
  if (typeof checkDomainAge === "undefined") {
    var { checkDomainAge } = require("./rdap.js");
  }
  module.exports = { analyzeLinks, extractHostname, extractDomainFromText, SHORTENER_DOMAINS, IPV4_REGEX };
}
