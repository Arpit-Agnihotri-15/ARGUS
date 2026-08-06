/**
 * Membrane 2 (part 2): Domain Visual Similarity & Typosquatting Filter
 *
 * Full UTS #39 confusables data is a large external table (thousands of
 * Unicode mappings maintained by the Unicode Consortium). For the hackathon
 * prototype, this file ships a compact "skeleton" map covering the
 * characters actually seen in real typosquatting campaigns. Swap
 * CONFUSABLES_MAP for the official confusablesSummary.txt table
 * (https://www.unicode.org/Public/security/latest/confusables.txt) post-hackathon
 * for full coverage.
 */
if (typeof module !== "undefined" && typeof similarity === "undefined") {
  var { similarity } = require("./levenshtein.js");
}

const CONFUSABLES_MAP = {
  "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t",
  "rn": "m", "vv": "w", "cl": "d",
  "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", // Cyrillic look-alikes
  "\u0456": "i", "\u0455": "s",
  "I": "l", "l": "l", "O": "o"
};

// Multi-character sequences must be checked before single characters
const MULTI_CHAR_KEYS = Object.keys(CONFUSABLES_MAP).filter(k => k.length > 1);

function toSkeleton(domain) {
  let s = domain.toLowerCase();
  for (const key of MULTI_CHAR_KEYS) {
    s = s.split(key).join(CONFUSABLES_MAP[key]);
  }
  return s
    .split("")
    .map(ch => CONFUSABLES_MAP[ch] || ch)
    .join("");
}

// Expanded seed list of commonly-impersonated brands. Still not exhaustive —
// add whatever's relevant to your judges/demo, or swap in a larger public list.
const PROTECTED_BRAND_DOMAINS = [
  "google.com", "amazon.com", "paypal.com", "microsoft.com",
  "apple.com", "netflix.com", "facebook.com", "chase.com",
  "bankofamerica.com", "wellsfargo.com",
  "instagram.com", "linkedin.com", "twitter.com", "x.com",
  "whatsapp.com", "outlook.com", "gmail.com", "yahoo.com",
  "dropbox.com", "adobe.com", "spotify.com", "ebay.com",
  "walmart.com", "target.com", "irs.gov", "usps.com",
  "fedex.com", "ups.com", "dhl.com", "hdfcbank.com",
  "icicibank.com", "sbi.co.in", "coinbase.com", "binance.com",
  "steamcommunity.com", "steampowered.com", "linkedin.com"
];

/**
 * Returns the closest protected brand domain and a similarity score (0-1).
 * similarity() comes from levenshtein.js — load that script first.
 */
function checkTyposquat(senderDomain) {
  const skeleton = toSkeleton(senderDomain);
  let best = { brand: null, score: 0 };

  for (const brand of PROTECTED_BRAND_DOMAINS) {
    const brandSkeleton = toSkeleton(brand);
    if (senderDomain === brand) continue; // exact match to a real brand domain isn't typosquatting
    const score = similarity(skeleton, brandSkeleton);
    if (score > best.score) best = { brand, score };
  }
  return best; // e.g. { brand: "amazon.com", score: 0.91 }
}

/**
 * Catches a different attack shape than checkTyposquat(): instead of a
 * character-level near-miss (paypa1.com), the brand's real domain string is
 * embedded verbatim somewhere it doesn't belong — as a prefix/suffix label
 * ("secure-paypal.com", "paypal.com-login.ru") or a fake subdomain in front
 * of the real destination ("paypal.com.account-verify.ru"). Levenshtein
 * similarity under-scores these because the overall string is much longer
 * than the brand domain, so this is a separate substring check: the brand
 * name is present, but the hostname is neither that brand's real domain nor
 * a genuine subdomain of it (which would end in "." + brand).
 */
function checkBrandImpersonation(hostname) {
  const h = (hostname || "").toLowerCase();
  for (const brand of PROTECTED_BRAND_DOMAINS) {
    if (h === brand) continue; // the real domain
    if (h.endsWith(`.${brand}`)) continue; // a genuine subdomain of the real domain
    if (h.includes(brand)) {
      return { brand, matched: true };
    }
  }
  return { brand: null, matched: false };
}

if (typeof module !== "undefined") {
  module.exports = { toSkeleton, checkTyposquat, checkBrandImpersonation, PROTECTED_BRAND_DOMAINS };
}
