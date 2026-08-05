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
 *
 * NOTE ON `var` (round-8 fix): this file is loaded directly as a page
 * content script (see manifest.json), sharing one global scope with
 * levenshtein.js/trustScore.js/content.js. If the content script bundle is
 * ever injected twice into the same page — e.g. reloading the unpacked
 * extension in chrome://extensions without refreshing the already-open
 * Gmail/Outlook tab — a `const`/`let` at this top level throws
 * "Identifier has already been declared" on the second injection, because
 * those bindings live in the page's shared global lexical scope across
 * <script> tags and can't be redeclared. `var` (and function declarations)
 * don't have that restriction — redeclaring is a no-op reassignment, not an
 * error — so every top-level binding in this file uses `var` specifically
 * so a duplicate injection degrades gracefully instead of crashing the
 * whole content script (which was breaking URL/typosquat/domain-age
 * detection entirely until a full page reload).
 */
if (typeof module !== "undefined" && typeof similarity === "undefined") {
  var { similarity } = require("./levenshtein.js");
}

var CONFUSABLES_MAP = {
  "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t",
  "rn": "m", "vv": "w", "cl": "d",
  "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", // Cyrillic look-alikes
  "\u0456": "i", "\u0455": "s",
  "I": "l", "l": "l", "O": "o"
};

// Multi-character sequences must be checked before single characters
var MULTI_CHAR_KEYS = Object.keys(CONFUSABLES_MAP).filter(k => k.length > 1);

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
var PROTECTED_BRAND_DOMAINS = [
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

if (typeof module !== "undefined") {
  module.exports = { toSkeleton, checkTyposquat, PROTECTED_BRAND_DOMAINS };
}
