/**
 * Membrane 5: Deep URL Structure Analysis (network-free)
 *
 * Everything in this file works from the URL string alone — no lookups, no
 * permissions beyond what content.js already had (reading the href/text
 * pairs it extracted from the DOM). This is the "strengthen URL analysis"
 * layer: homograph/mixed-script detection, brand impersonation via literal
 * substring (distinct from the fuzzy Levenshtein typosquat check in
 * confusables.js), suspicious URL structure (embedded credentials,
 * open-redirect-style parameters, excessive subdomain depth), and
 * known-risky download extensions. See lib/threatIntel.js for the two
 * checks that do require a network call (blacklist + live reachability).
 */

const RISKY_DOWNLOAD_EXTENSIONS = new Set([
  "exe", "scr", "bat", "cmd", "com", "pif", "msi", "jar", "apk",
  "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "psm1", "lnk",
  "hta", "gadget", "cpl", "reg", "iso", "img"
]);

// Open-redirect-style query parameter names: a link that carries one of
// these AND whose value is itself a full URL is a classic "safe-looking
// domain, attacker-controlled destination" redirect pattern.
const OPEN_REDIRECT_PARAM_NAMES = new Set([
  "url", "redirect", "redirect_uri", "redirecturl", "next", "continue",
  "return", "returnurl", "return_to", "dest", "destination", "target",
  "go", "link", "u", "out", "forward"
]);

// Compact script-range check — enough to catch the mixed Latin/Cyrillic
// and Latin/Greek homograph domains seen in real campaigns (e.g. а mixed
// Cyrillic "а" (U+0430) inside an otherwise-Latin brand name), independent
// of whether it happens to match a known brand's skeleton. confusables.js's
// checkTyposquat() already normalizes these look-alikes when comparing
// against protected brands; this catches the broader "mixed script at all"
// signal even when there's no specific brand match.
function hasMixedScript(hostname) {
  const hasLatin = /[a-z]/i.test(hostname);
  const hasCyrillic = /[\u0400-\u04FF]/.test(hostname);
  const hasGreek = /[\u0370-\u03FF]/.test(hostname);
  return hasLatin && (hasCyrillic || hasGreek);
}

function isPunycode(hostname) {
  return hostname.split(".").some(label => label.startsWith("xn--"));
}

/**
 * Brand impersonation via literal substring in a subdomain/label position,
 * e.g. "paypal.com.security-check.xyz" or "www-paypal-com-login.evil.net".
 * Distinct from checkTyposquat() in confusables.js, which does fuzzy
 * (Levenshtein) matching of the *registrable* domain against a brand list —
 * this catches the "real brand spelling, wrong actual domain" pattern,
 * which a fuzzy edit-distance check on the registrable domain alone won't.
 */
function checkBrandImpersonationSubstring(hostname, protectedBrands) {
  const bareHost = (hostname || "").toLowerCase().replace(/^www\./, "");
  const normalizedHost = bareHost.replace(/[^a-z0-9]/g, "");

  for (const brand of protectedBrands) {
    if (bareHost === brand || bareHost.endsWith(`.${brand}`)) continue; // the real domain or a real subdomain of it
    const brandName = brand.split(".")[0];
    const normalizedBrand = brandName.replace(/[^a-z0-9]/g, "");
    if (normalizedBrand.length >= 4 && normalizedHost.includes(normalizedBrand)) {
      return brand;
    }
  }
  return null;
}

/**
 * Structural red flags that don't depend on any specific brand: userinfo
 * spoofing (https://paypal.com@evil.tld/ — browsers show "evil.tld" as the
 * real host but the link *looks* like it starts with paypal.com), unusually
 * deep subdomain chains used to bury the real domain, and open-redirect
 * parameters that hand off to a second, attacker-controlled URL.
 */
function checkSuspiciousStructure(href) {
  const flags = [];

  // Userinfo-before-host spoof — check the raw string since URL parsing
  // normalizes/hides this.
  if (/^https?:\/\/[^/@]+@/i.test(href)) {
    flags.push("URL contains an embedded username before the real host (classic spoofing trick)");
  }

  try {
    const u = new URL(href);
    if (u.hostname.split(".").length >= 5) {
      flags.push("unusually deep subdomain chain, often used to bury the real domain");
    }
    for (const [key, value] of u.searchParams.entries()) {
      if (OPEN_REDIRECT_PARAM_NAMES.has(key.toLowerCase()) && /^https?:\/\//i.test(value)) {
        flags.push(`open-redirect-style parameter "${key}" hands off to a second URL`);
        break;
      }
    }
  } catch (e) {
    // Unparsable URL — nothing further to check structurally.
  }

  return flags;
}

function checkMaliciousDownloadExtension(href) {
  try {
    const path = new URL(href).pathname.toLowerCase();
    const match = path.match(/\.([a-z0-9]+)$/);
    if (match && RISKY_DOWNLOAD_EXTENSIONS.has(match[1])) return match[1];
  } catch (e) {
    // Unparsable URL — treat as no extension signal.
  }
  return null;
}

if (typeof module !== "undefined") {
  module.exports = {
    hasMixedScript, isPunycode, checkBrandImpersonationSubstring,
    checkSuspiciousStructure, checkMaliciousDownloadExtension,
    RISKY_DOWNLOAD_EXTENSIONS, OPEN_REDIRECT_PARAM_NAMES
  };
}
