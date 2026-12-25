// Public TXT records describe policy publication. Only provider metadata
// can report authentication results for a particular delivery.
// null = unavailable, [] = the resolver confirmed no records.
async function lookupTxt(name, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      "https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=TXT",
      { headers: { Accept: "application/dns-json" }, signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data.TC || (data.Status !== 0 && data.Status !== 3)) return null;
    if (data.Answer === undefined) return [];
    if (!Array.isArray(data.Answer)) return null;
    if (!data.Answer.length) return [];
    if (data.Status !== 0 || data.Answer.some(r => !r || ![5, 16].includes(r.type) || typeof r.data !== "string")) return null;
    const records = data.Answer.filter(r => r.type === 16);
    // A CNAME alone does not establish whether the target has a policy.
    return records.length ? records.map(r => r.data.trim().replace(/"\s*"/g, "").replace(/^"|"$/g, "")) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkSpfRecord(domain, timeoutMs = 2500) {
  const records = await lookupTxt(domain, timeoutMs);
  return records === null ? null : records.some(r => /^v=spf1(?:\s|$)/i.test(r));
}

async function checkDmarcRecord(domain, timeoutMs = 2500) {
  const records = await lookupTxt("_dmarc." + domain, timeoutMs);
  if (records === null) return { published: null, policy: null };
  const record = records.find(r => /^v=DMARC1\s*(?:;|$)/i.test(r));
  const policy = record?.match(/;\s*p\s*=\s*(reject|quarantine|none)\s*(?:;|$)/i);
  return { published: !!record, policy: policy?.[1].toLowerCase() ?? null };
}

if (typeof module !== "undefined") module.exports = { checkSpfRecord, checkDmarcRecord };
