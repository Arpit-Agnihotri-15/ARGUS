/**
 * Membrane 4: Deep URL / Link Heuristics
 *
 * Pure, local, network-free checks against a single URL. Complements
 * linkAnalysis.js (which handles per-email aggregation + the network-backed
 * domain-age and live-reachability checks). Kept in its own file so the
 * "what counts as suspicious" rules are easy to find and tune in one place.
 *
 * Honesty note (documented, not hidden — same spirit as the SPF/DKIM and
 * RDAP limitation notes elsewhere in this codebase): this is a curated,
 * client-side heuristic list, not a live threat-intelligence feed or a
 * trained ML phishing-detection model. There's no server-side infrastructure
 * or API key wired up for either of those in this extension. What's here —
 * suspicious TLDs, shortener/IP-literal detection, homograph/typosquat via
 * confusables.js, suspicious query parameters, brand-impersonation-in-path,
 * and known malicious-download extensions — is a reasonable, explainable
 * proxy for those signals, and every hit is shown to the user with the
 * specific reason it was flagged rather than an opaque "AI says risky".
 */

// TLDs disproportionately used in abuse campaigns because they're free or
// very cheap to register. A hit here is a mild signal, not a verdict on its
// own — plenty of legitimate sites use them too.
var SUSPICIOUS_TLDS = new Set([
  "tk", "ml", "ga", "cf", "gq", "xyz", "top", "work", "click", "link",
  "zip", "mov", "country", "stream", "gdn", "cam", "quest", "monster",
  "rest", "cyou", "bond"
]);

// Query-parameter names commonly used to smuggle an open-redirect target —
// the visible link goes to a trusted domain, but the parameter forwards the
// visitor somewhere else entirely.
var REDIRECT_PARAM_KEYS = new Set([
  "url", "u", "redirect", "redir", "redirecturl", "returnurl", "return_to",
  "next", "dest", "destination", "continue", "target", "out", "goto", "link"
]);

// Extensions that, when offered as a direct download from an email link,
// are heavily associated with malware delivery.
var MALICIOUS_DOWNLOAD_EXT_REGEX = /\.(exe|scr|bat|cmd|com|pif|vbs|vbe|js|jse|wsf|ws|jar|msi|apk|hta|lnk|iso|dmg)(\?|#|$)/i;

function extractHostname(href) {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch (e) {
    return null;
  }
}

function getTld(hostname) {
  if (!hostname) return null;
  const parts = hostname.split(".");
  return parts.length > 1 ? parts[parts.length - 1] : null;
}

/**
 * Looks for a protected brand name appearing in the hostname/path/query as
 * a plain substring — or a homoglyph/leetspeak variant of one, via the same
 * skeleton normalization confusables.js uses for typosquat detection (so
 * "paypa1-secure-login.example-host.tk" is caught even though "paypal"
 * isn't literally present) — while the actual registrable domain is NOT
 * that brand. This is a coarser, cheaper companion to the Levenshtein/
 * homoglyph typosquat check in confusables.js — it catches "brand keyword
 * (possibly obfuscated) stuffed into an unrelated domain" rather than
 * "domain that visually resembles the brand's own domain as a whole".
 */
function checkBrandImpersonation(hostname, href, protectedBrands) {
  if (!hostname) return null;
  const rawHaystack = `${hostname}${(() => { try { return new URL(href).pathname + new URL(href).search; } catch (e) { return ""; } })()}`.toLowerCase();
  const canSkeletonize = typeof toSkeleton === "function";
  const skeletonHaystack = canSkeletonize ? toSkeleton(rawHaystack) : rawHaystack;

  for (const brandDomain of protectedBrands) {
    const brand = brandDomain.split(".")[0];
    if (brand.length < 4) continue; // avoid noisy short-name false positives
    if (hostname === brandDomain || hostname.endsWith(`.${brandDomain}`)) continue; // genuinely that brand
    const brandNeedle = canSkeletonize ? toSkeleton(brand) : brand;
    if (rawHaystack.includes(brand) || skeletonHaystack.includes(brandNeedle)) {
      return { brand: brandDomain };
    }
  }
  return null;
}

/**
 * Runs every local (non-network) check against one {href, text} link.
 * Returns a flags object; each true/non-null flag becomes a line item and a
 * score deduction in trustScore.js. Never throws — an unparseable href just
 * comes back with everything false/null rather than blocking the scan.
 */
function analyzeUrlLocal(link, protectedBrands) {
  const href = link?.href || "";
  const text = link?.text || "";
  const flags = {
    hostname: null,
    isInsecureHttp: false,
    isSuspiciousTld: false,
    hasRedirectParam: false,
    hasMaliciousDownloadExt: false,
    brandImpersonation: null
  };

  let parsed;
  try {
    parsed = new URL(href);
  } catch (e) {
    return flags;
  }

  const hostname = parsed.hostname.toLowerCase();
  flags.hostname = hostname;
  flags.isInsecureHttp = parsed.protocol === "http:";

  const tld = getTld(hostname);
  flags.isSuspiciousTld = !!tld && SUSPICIOUS_TLDS.has(tld);

  for (const key of parsed.searchParams.keys()) {
    const val = parsed.searchParams.get(key) || "";
    if (REDIRECT_PARAM_KEYS.has(key.toLowerCase()) && /^https?:\/\//i.test(val)) {
      flags.hasRedirectParam = true;
      break;
    }
  }

  flags.hasMaliciousDownloadExt = MALICIOUS_DOWNLOAD_EXT_REGEX.test(parsed.pathname);
  flags.brandImpersonation = checkBrandImpersonation(hostname, href, protectedBrands || []);

  return flags;
}

if (typeof module !== "undefined") {
  if (typeof toSkeleton === "undefined") {
    var { toSkeleton } = require("./confusables.js");
  }
  module.exports = {
    analyzeUrlLocal, checkBrandImpersonation, extractHostname, getTld,
    SUSPICIOUS_TLDS, REDIRECT_PARAM_KEYS, MALICIOUS_DOWNLOAD_EXT_REGEX
  };
}
