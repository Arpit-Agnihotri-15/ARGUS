/**
 * Link Reputation Analysis (feeds the Trust Score Engine's "links" category)
 *
 * v0.10 — "Strengthen URL Analysis" round: expanded from 5 checks to a
 * broader set of modern phishing indicators. Everything here is still
 * computed entirely from the extracted {href, text} pairs the content
 * script already has in the DOM, plus the existing RDAP/typosquat helpers
 * — no new host_permissions, so no broader access to arbitrary sites was
 * requested. Two checks are explicitly *heuristic* because a real answer
 * would require fetching the destination URL itself (which this
 * privacy-preserving, no-arbitrary-network-access design doesn't do):
 *   - "redirects": flagged only when the URL's own query string carries an
 *     obvious open-redirect parameter (?url=, ?redirect=, ?next=, ...), not
 *     by actually following the chain.
 *   - "blacklists": a compact static list of domains/TLDs with a well-known
 *     pattern of phishing abuse, not a live threat-intel feed. See the
 *     SUSPICIOUS_TLDS / KNOWN_MALICIOUS_DOMAINS comments below for how to
 *     wire in a real feed later.
 *
 * Checks performed per email:
 * 1. IP-literal URLs        — href host is a raw IP instead of a domain
 * 2. URL shorteners          — known shortener domains that hide the real target
 * 3. Anchor-text mismatch    — visible link text names one domain, href goes elsewhere
 * 4. Link-domain typosquat   — reuses the same Levenshtein/homoglyph check as sender domains
 * 5. Link-domain age         — reuses RDAP, same as Membrane 3, capped to a few unique
 *    domains per email so a newsletter with 20 links to the same domain doesn't cost 20 lookups.
 * 6. Missing HTTPS           — href uses plain http:// instead of https://
 * 7. Punycode / mixed-script — hostname is IDN-encoded (xn--) or mixes character sets in a
 *    single label, the classic homograph-attack setup (e.g. а pple.com with a Cyrillic "а")
 * 8. Suspicious TLD          — domain sits on a TLD disproportionately used for throwaway/
 *    abuse registrations (free or near-free TLDs favored by phishing kits)
 * 9. Brand-name-in-subdomain — a protected brand name appears as a subdomain/hyphenated
 *    segment of a domain that isn't actually that brand (paypal-secure-login.verify-x.com)
 * 10. Suspicious redirect param — query string carries an open-redirect-shaped parameter
 * 11. Malicious-looking download — path ends in an executable/script/macro-enabled extension,
 *    or shows a double-extension disguise (invoice.pdf.exe)
 * 12. Known-bad domain (static list) — placeholder hook for a real blacklist/threat-intel feed
 */

const SHORTENER_DOMAINS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly",
  "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at"
]);
const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;
const MAX_DOMAIN_AGE_CHECKS = 5; // cap network calls per email

// Free/near-free TLDs that see disproportionate use in throwaway phishing
// registrations. A domain on one of these isn't automatically malicious —
// it's a mild, cheap signal that combines with the others.
const SUSPICIOUS_TLDS = new Set([
  "tk", "ml", "ga", "cf", "gq", "top", "xyz", "work", "click", "link",
  "zip", "mov", "loan", "download", "review", "country", "kim", "men",
  "gdn", "bid", "party", "trade", "date", "faith", "science", "webcam"
]);

// Placeholder static blacklist. Swap for a real threat-intel feed (Google
// Safe Browsing lookup API, PhishTank export, OpenPhish, etc.) via a
// server-side proxy — this file intentionally does not call out to a live
// service, to keep the extension's "no email content leaves your device"
// privacy claim true by default.
const KNOWN_MALICIOUS_DOMAINS = new Set([]);

const OPEN_REDIRECT_PARAM_NAMES = /^(url|u|redirect|redirect_uri|redirecturl|next|continue|return|returnurl|dest|destination|target|go|out|link)$/i;

const MALICIOUS_EXTENSIONS = /\.(exe|scr|bat|cmd|com|pif|vbs|vbe|js|jse|wsf|jar|msi|apk|dmg|ps1|reg|hta|docm|xlsm|pptm)$/i;
const DOUBLE_EXTENSION_REGEX = /\.(pdf|doc|docx|xls|xlsx|jpg|png|zip|txt)\.(exe|scr|bat|cmd|vbs|js|jar|msi|hta)$/i;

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

// Homograph-attack detector: an IDN-encoded label (xn--) is punycode for
// non-ASCII characters — legitimate for genuinely international domains,
// but also the standard vector for lookalike domains (е.g. Cyrillic "а"
// swapped into "apple.com"). We flag it as a signal, not a verdict — it
// combines with typosquat/brand checks rather than penalizing alone.
function hasPunycodeLabel(hostname) {
  return hostname.split(".").some(label => label.startsWith("xn--"));
}

// A domain mixing character scripts within one label (e.g. Latin "a" next
// to Cyrillic "р") is a strong homograph signal even without a punycode
// prefix, since some browsers/mail clients render already-decoded Unicode.
const SCRIPT_RANGES = [
  { name: "cyrillic", re: /[\u0400-\u04FF]/ },
  { name: "greek", re: /[\u0370-\u03FF]/ },
  { name: "latin", re: /[a-z]/ }
];
function hasMixedScript(hostname) {
  const label = hostname.replace(/^xn--/, "");
  const scriptsPresent = SCRIPT_RANGES.filter(r => r.re.test(label));
  return scriptsPresent.length > 1;
}

function getTld(hostname) {
  const parts = hostname.split(".");
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

// Extracts a bare brand name (no TLD) from the protected-brand list, e.g.
// "paypal.com" -> "paypal", for substring matching against link hostnames.
function brandNamesFromProtectedList() {
  if (typeof PROTECTED_BRAND_DOMAINS === "undefined") return [];
  return PROTECTED_BRAND_DOMAINS.map(d => d.split(".")[0]);
}

// Flags a hostname that contains a protected brand's name as a
// subdomain/hyphenated segment while not actually being that brand's real
// domain — e.g. "paypal-secure-login.verify-x.com" or
// "accounts.paypal.security-check.net". This is deliberately separate from
// the Levenshtein-based typosquat check, which is tuned for *misspellings*
// of the brand domain itself and won't catch a brand name pasted whole
// into an unrelated domain.
function checkBrandImpersonation(hostname) {
  const registrableDomain = hostname.split(".").slice(-2).join(".");
  for (const brand of PROTECTED_BRAND_DOMAINS || []) {
    if (registrableDomain === brand) continue; // the real domain, not impersonation
    const brandName = brand.split(".")[0];
    if (brandName.length < 4) continue; // skip short brand names, too many false positives
    const re = new RegExp(`(^|[.-])${brandName}([.-]|$)`, "i");
    if (re.test(hostname)) return brandName;
  }
  return null;
}

function hasSuspiciousRedirectParam(href) {
  try {
    const params = new URL(href).searchParams;
    for (const key of params.keys()) {
      if (OPEN_REDIRECT_PARAM_NAMES.test(key)) {
        const val = params.get(key) || "";
        // Only counts if the parameter value itself looks like a URL —
        // avoids flagging e.g. "?next=step2" on an ordinary multi-step form.
        if (/^https?:\/\//i.test(val) || /%2F%2F|%3A%2F%2F/i.test(val)) return true;
      }
    }
  } catch (e) { /* not a parseable URL */ }
  return false;
}

function checkMaliciousDownload(href) {
  let pathname = "";
  try { pathname = new URL(href).pathname; } catch (e) { return null; }
  if (DOUBLE_EXTENSION_REGEX.test(pathname)) return "double-extension disguise";
  if (MALICIOUS_EXTENSIONS.test(pathname)) return "executable/script file type";
  return null;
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
    linksScanned: links ? links.length : 0,
    noHttpsCount: 0,
    homographDomains: [],
    suspiciousTldDomains: [],
    brandImpersonationDomains: [],
    redirectParamCount: 0,
    maliciousDownloadLinks: [],
    blacklistedDomains: []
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

    if (/^http:\/\//i.test(link.href)) result.noHttpsCount++;

    if (hasSuspiciousRedirectParam(link.href)) result.redirectParamCount++;

    const downloadReason = checkMaliciousDownload(link.href);
    if (downloadReason) result.maliciousDownloadLinks.push({ href: link.href, reason: downloadReason });
  }

  // Everything below is per-unique-hostname, pure/local (no network) except
  // the domain-age RDAP block at the end — cheap enough to run for every
  // unique hostname in the email.
  for (const hostname of uniqueHostnames) {
    const match = checkTyposquat(hostname);
    if (match.score >= 0.82) {
      result.typosquatDomains.push({ domain: hostname, brand: match.brand, score: match.score });
    }

    if (hasPunycodeLabel(hostname) || hasMixedScript(hostname)) {
      result.homographDomains.push({ domain: hostname });
    }

    if (SUSPICIOUS_TLDS.has(getTld(hostname))) {
      result.suspiciousTldDomains.push({ domain: hostname, tld: getTld(hostname) });
    }

    const impersonatedBrand = checkBrandImpersonation(hostname);
    if (impersonatedBrand) {
      result.brandImpersonationDomains.push({ domain: hostname, brand: impersonatedBrand });
    }

    if (KNOWN_MALICIOUS_DOMAINS.has(hostname)) {
      result.blacklistedDomains.push({ domain: hostname });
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

/**
 * Attachment risk analysis (round-10 addition).
 *
 * Takes the filenames content.js extracted from Gmail's `download_url`
 * attributes (mimetype:filename:url) and flags the same risky-extension /
 * double-extension patterns already used for malicious download LINKS
 * above — reusing MALICIOUS_EXTENSIONS / DOUBLE_EXTENSION_REGEX rather than
 * duplicating that list. This is a filename/extension heuristic, the same
 * kind of signal the rest of this file already relies on — not a real
 * virus/malware scan of the file's actual bytes (this extension has no
 * access to attachment content, only the DOM's filename metadata, and
 * doesn't claim otherwise).
 */
function checkAttachmentRisk(filename) {
  if (DOUBLE_EXTENSION_REGEX.test(filename)) return "double-extension disguise";
  if (MALICIOUS_EXTENSIONS.test(filename)) return "executable/script file type";
  return null;
}

function analyzeAttachments(attachments) {
  const result = { attachmentsScanned: attachments ? attachments.length : 0, riskyAttachments: [] };
  if (!attachments || attachments.length === 0) return result;
  for (const a of attachments) {
    const reason = checkAttachmentRisk(a.filename || "");
    if (reason) result.riskyAttachments.push({ filename: a.filename, reason });
  }
  return result;
}

if (typeof module !== "undefined") {
  if (typeof checkTyposquat === "undefined") {
    var { checkTyposquat, PROTECTED_BRAND_DOMAINS } = require("./confusables.js");
  }
  if (typeof checkDomainAge === "undefined") {
    var { checkDomainAge } = require("./rdap.js");
  }
  module.exports = {
    analyzeLinks, extractHostname, extractDomainFromText, SHORTENER_DOMAINS, IPV4_REGEX,
    hasPunycodeLabel, hasMixedScript, getTld, checkBrandImpersonation,
    hasSuspiciousRedirectParam, checkMaliciousDownload, SUSPICIOUS_TLDS,
    KNOWN_MALICIOUS_DOMAINS, MALICIOUS_EXTENSIONS, analyzeAttachments, checkAttachmentRisk
  };
}
