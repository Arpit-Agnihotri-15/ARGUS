/**
 * Membrane 5: Live URL Transport & Redirect Check
 *
 * Only ever called from background.js (the service worker), never from
 * content.js. Following redirects and validating HTTPS/TLS for an arbitrary
 * third-party URL means fetching that URL cross-origin, which content
 * scripts can't reliably do (they inherit the page's CORS restrictions);
 * the background service worker can, because the extension's
 * host_permissions ("http://[ALL_URLS]", "https://[ALL_URLS]" wildcard patterns)
 * exempt its own fetches
 * from CORS enforcement. That broad host permission is what makes this
 * membrane possible — see manifest.json / README for why it's requested.
 *
 * A HEAD request is tried first (cheapest); some servers reject HEAD, so a
 * GET fallback is used, but the body is never read — only status/URL/
 * headers matter here, and email content never factors into this call.
 *
 * Every failure mode (timeout, DNS failure, TLS handshake failure,
 * connection refused, CORS-adjacent network errors) is reported as
 * "unreachable" — a neutral/unavailable result, not an automatic
 * confirmed-malicious verdict. A dead link is often just a dead link.
 */
async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkUrlLive(url, timeoutMs = 3000) {
  let res;
  try {
    res = await fetchWithTimeout(url, { method: "HEAD", redirect: "follow" }, timeoutMs);
  } catch (err) {
    try {
      res = await fetchWithTimeout(url, { method: "GET", redirect: "follow" }, timeoutMs);
    } catch (err2) {
      console.warn("[AEGIS] Live URL check failed for", url, err2.name);
      return { reachable: false, error: err2.name };
    }
  }

  const finalUrl = res.url || url;
  let finalIsHttp = false;
  let finalHostname = null;
  try {
    const parsedFinal = new URL(finalUrl);
    finalIsHttp = parsedFinal.protocol === "http:";
    finalHostname = parsedFinal.hostname.toLowerCase();
  } catch (e) {
    // leave defaults
  }

  let originalHostname = null;
  try {
    originalHostname = new URL(url).hostname.toLowerCase();
  } catch (e) {
    // leave null
  }

  const redirectedToDifferentDomain =
    !!finalHostname && !!originalHostname &&
    finalHostname !== originalHostname &&
    !finalHostname.endsWith(`.${originalHostname}`);

  return {
    reachable: true,
    status: res.status,
    finalUrl,
    finalIsHttp,
    redirected: finalUrl !== url,
    redirectedToDifferentDomain
  };
}

if (typeof module !== "undefined") module.exports = { checkUrlLive };
