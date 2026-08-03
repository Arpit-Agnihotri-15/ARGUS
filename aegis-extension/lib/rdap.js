/**
 * Membrane 3: Domain Metadata & Registration Age Filter
 *
 * IMPORTANT LIMITATION (documented, not hidden): most registrar RDAP servers
 * do not set Access-Control-Allow-Origin, so a direct browser fetch from the
 * extension will fail with a CORS error for many TLDs. rdap.org acts as a
 * public bootstrap/proxy and works for the demo, but a production build
 * should route through your own minimal stateless relay (forwards only the
 * domain name, returns only the creation date, logs nothing) to guarantee
 * reliability during a live demo.
 */
async function checkDomainAge(domain, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      signal: controller.signal
    });
    if (!res.ok) return null; // domain not found in RDAP, or CORS-blocked — neutral, not a fail

    const data = await res.json();
    const registrationEvent = (data.events || []).find(e => e.eventAction === "registration");
    if (!registrationEvent) return null;

    const registeredDate = new Date(registrationEvent.eventDate);
    const ageDays = Math.floor((Date.now() - registeredDate.getTime()) / (1000 * 60 * 60 * 24));
    return ageDays;
  } catch (err) {
    console.warn("[PhishingDefense] RDAP lookup failed/timed out for", domain, err.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

if (typeof module !== "undefined") module.exports = { checkDomainAge };
