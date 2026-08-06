/**
 * Membrane 3: Domain Metadata & Registration Age Filter
 *
 * IMPORTANT LIMITATION (documented, not hidden): most registrar RDAP servers
 * do not set Access-Control-Allow-Origin, so a direct browser fetch from the
 * extension will fail with a CORS error for many TLDs. rdap.org acts as a
 * public bootstrap/proxy and works for most demos, but a production build
 * should route through your own minimal stateless relay (forwards only the
 * domain name, returns only the creation date, logs nothing) to guarantee
 * reliability.
 *
 * Bug fix (v0.8): domain age was showing wildly wrong values (11,000+ days)
 * for genuinely new domains. Root cause — when rdap.org can't find/serve the
 * exact queried domain, it can still return HTTP 200 with a *different*
 * RDAP object (e.g. the parent registry/TLD's own record, or a stale/cached
 * neighbor), which has its own, usually much older, registration event. The
 * old code trusted whatever "registration" event it found without checking
 * that the response was actually describing the domain that was asked for.
 * Fix: verify `ldhName`/`unicodeName` in the response matches the queried
 * domain (case-insensitively, trailing dot ignored) before trusting any
 * date from it. Also reject nonsensical dates (in the future, or malformed)
 * instead of silently returning them. Any of these failure modes now
 * returns `null` — surfaced to the user as "Unknown" — rather than a
 * confident-looking wrong number.
 */
function normalizeDomainForCompare(domain) {
  return (domain || "").toLowerCase().replace(/\.$/, "");
}

async function checkDomainAge(domain, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      signal: controller.signal
    });
    if (!res.ok) return null; // domain not found in RDAP, or CORS-blocked — neutral, not a fail

    const data = await res.json();

    // Verify the response is actually describing the domain we asked about,
    // not a fallback/parent object rdap.org served instead.
    const returnedName = normalizeDomainForCompare(data.ldhName || data.unicodeName || "");
    const queriedName = normalizeDomainForCompare(domain);
    if (data.objectClassName !== "domain" || !returnedName || returnedName !== queriedName) {
      return null;
    }

    const registrationEvent = (data.events || []).find(e => e.eventAction === "registration");
    if (!registrationEvent || !registrationEvent.eventDate) return null;

    const registeredDate = new Date(registrationEvent.eventDate);
    if (Number.isNaN(registeredDate.getTime())) return null;

    const ageMs = Date.now() - registeredDate.getTime();
    if (ageMs < 0) return null; // registration date in the future — untrustworthy data, not a fail

    return Math.floor(ageMs / (1000 * 60 * 60 * 24));
  } catch (err) {
    console.warn("[AEGIS] RDAP lookup failed/timed out for", domain, err.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

if (typeof module !== "undefined") module.exports = { checkDomainAge };
