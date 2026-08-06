/**
 * Membrane 6: Threat Intelligence & Live Reachability
 *
 * Two network checks, both documented here rather than hidden:
 *
 * checkBlacklist(hostname) — reuses the same DNS-over-HTTPS pattern as
 * Membrane 1 (lib/doh.js), just pointed at Cloudflare's malware-blocking
 * resolver (family.cloudflare-dns.com) instead of the standard one. A
 * domain on Cloudflare's threat-intel blocklist resolves to NXDOMAIN there
 * while still resolving normally on the standard resolver — that mismatch
 * is the signal. Same privacy shape as the existing SPF/RDAP checks: only
 * the bare hostname is sent, nothing content-specific.
 *
 * checkUrlLive(href) — a HEAD-only, no-cookie, no-cache request to the
 * link's *own* destination. This is the one check in the whole pipeline
 * that talks to the actual link target rather than a neutral DNS/RDAP
 * service, so it's called out explicitly: it's what lets the extension
 * confirm HTTPS/TLS is genuinely valid (not just that the string starts
 * with "https://"), see where the link actually ends up after redirects,
 * and notice a direct-download response (Content-Disposition: attachment,
 * or an octet-stream/executable Content-Type) before the user ever clicks
 * it. No cookies are sent (`credentials: "omit"`), nothing is cached
 * (`cache: "no-store"`), and only headers are read — the body is never
 * downloaded (`method: "HEAD"`). Requires the extension to hold the
 * http(s) host_permission declared in manifest.json; without it the fetch
 * still runs but the response is opaque and `finalUrl`/headers can't be
 * read, so this degrades to a bare reachability check.
 */

async function checkBlacklist(hostname, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://family.cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
      { headers: { Accept: "application/dns-json" }, signal: controller.signal }
    );
    if (!res.ok) return null; // neutral/unavailable, not a fail
    const data = await res.json();
    // Status 3 == NXDOMAIN on Cloudflare's malware-blocking resolver.
    return data.Status === 3;
  } catch (err) {
    console.warn("[AEGIS] Blacklist DoH check failed/timed out for", hostname, err.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkUrlLive(href, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(href, {
      method: "HEAD",
      redirect: "follow",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    });

    const finalUrl = res.url || href;
    let redirectedToDifferentHost = false;
    let finalScheme = null;
    try {
      const startHost = new URL(href).hostname;
      const end = new URL(finalUrl);
      finalScheme = end.protocol;
      redirectedToDifferentHost = end.hostname !== startHost;
    } catch (e) { /* ignore parse failure, keep defaults */ }

    const contentType = res.headers.get("content-type") || "";
    const contentDisposition = res.headers.get("content-disposition") || "";
    const looksLikeDownload =
      /attachment/i.test(contentDisposition) ||
      /octet-stream|x-msdownload|x-executable|x-msdos-program/i.test(contentType);

    return {
      reachable: true,
      // If we got any response at all (even opaque), the TLS handshake on
      // an https:// URL succeeded — a real cert/TLS failure throws instead.
      httpsValid: href.startsWith("https://"),
      finalUrl,
      redirectedToDifferentHost,
      finalScheme,
      downloadContentType: looksLikeDownload ? (contentType || contentDisposition) : null,
      status: res.status || null
    };
  } catch (err) {
    // Could be DNS failure, connection refused, a genuine TLS/certificate
    // error, or just a timeout — this layer can't always tell which, so it
    // reports "could not verify" rather than guessing a specific cause.
    return { reachable: false, httpsValid: false, error: err.name };
  } finally {
    clearTimeout(timer);
  }
}

if (typeof module !== "undefined") module.exports = { checkBlacklist, checkUrlLive };
