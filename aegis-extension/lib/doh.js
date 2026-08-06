/**
 * Membrane 1: Cryptographic Authentication Filter
 *
 * IMPORTANT LIMITATION (documented, not hidden): a webmail DOM never exposes
 * the raw Authentication-Results / DKIM-Signature headers, so this file can
 * only check whether the sending domain PUBLISHES a valid SPF record via
 * DNS-over-HTTPS — it cannot confirm the specific message passed DKIM
 * alignment. For real DKIM verification, fetch the raw message via the
 * Gmail API or Microsoft Graph API (OAuth, read-only scope) and inspect
 * Authentication-Results directly. That's a Phase 2 stretch goal; this
 * function is the fast, dependency-free version for the initial demo.
 */
async function checkSpfRecord(domain, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=TXT`,
      { headers: { Accept: "application/dns-json" }, signal: controller.signal }
    );
    if (!res.ok) return null; // treat as neutral/unavailable, not a fail

    const data = await res.json();
    const records = (data.Answer || []).map(a => a.data || "");
    const hasSpf = records.some(r => r.includes("v=spf1"));
    return hasSpf; // true = SPF published, false = no SPF record found
  } catch (err) {
    console.warn("[AEGIS] DoH lookup failed/timed out for", domain, err.name);
    return null; // network failure or timeout — score as neutral, never as a false positive
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Membrane 1b: DMARC Policy Filter
 *
 * Same DNS-over-HTTPS approach as SPF, checking `_dmarc.<domain>` for a
 * `v=DMARC1` TXT record. Like the SPF check, this confirms the domain
 * *publishes* a DMARC policy — it cannot confirm the specific message
 * actually passed DKIM/SPF alignment under that policy (that requires the
 * raw Authentication-Results header, which a webmail DOM never exposes;
 * see the note at the top of checkSpfRecord). Presence/absence of a
 * published policy is still a meaningful, evidence-based authentication
 * signal on its own.
 */
async function checkDmarcRecord(domain, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent("_dmarc." + domain)}&type=TXT`,
      { headers: { Accept: "application/dns-json" }, signal: controller.signal }
    );
    if (!res.ok) return null; // neutral/unavailable, not a fail

    const data = await res.json();
    const records = (data.Answer || []).map(a => a.data || "");
    const hasDmarc = records.some(r => r.includes("v=DMARC1"));
    return hasDmarc;
  } catch (err) {
    console.warn("[AEGIS] DMARC DoH lookup failed/timed out for", domain, err.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

if (typeof module !== "undefined") module.exports = { checkSpfRecord, checkDmarcRecord };
