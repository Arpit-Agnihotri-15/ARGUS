// MV3 worker only. Serialize short storage operations across tabs. Network
// requests run outside this queue. A revision survives worker restarts so a
// scan started before a clear/trust change cannot restore discarded results.
const ScanStorage = (() => {
  const local = chrome.storage.local;
  const day = 86400000;
  const zoneKeys = ["dangerZoneLog", "moderateZoneLog"];
  const lookup = key => /^(domain|linkAge):/.test(key);
  const validEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const recent = (ts, now) => Number.isFinite(ts) && ts <= now && now - ts < 30 * day;
  const byAge = entries => entries.sort((a, b) => b[1].ts - a[1].ts);
  let pending = Promise.resolve();
  function enqueue(task) {
    const result = pending.then(task);
    pending = result.catch(() => {});
    return result;
  }

  function history(values, now) {
    return Object.fromEntries(Object.entries(values || {})
      .filter(([address, ts]) => validEmail(address) && recent(ts, now))
      .sort((a, b) => b[1] - a[1]).slice(0, 500));
  }
  function firstSeen(address, revision) {
    const email = String(address || "").trim().toLowerCase();
    if (!validEmail(email)) return Promise.resolve(null);
    return enqueue(async () => {
      const { senderFirstSeen, cacheRevision = 0 } = await local.get(["senderFirstSeen", "cacheRevision"]);
      if (revision !== undefined && revision !== cacheRevision) return null;
      const now = Date.now();
      const first = senderFirstSeen?.[email];
      if (recent(first, now)) return Math.floor((now - first) / day);
      await local.set({ senderFirstSeen: history({ [email]: now, ...history(senderFirstSeen, now) }, now) });
      return 0;
    });
  }

  function saveLookup(key, value, revision) {
    return enqueue(async () => {
      const { cacheRevision = 0 } = await local.get("cacheRevision");
      if (lookup(key) && (revision === undefined || revision === cacheRevision)) {
        await local.set({ [key]: { value, ts: Date.now() } });
      }
    });
  }

  function scans(values, now) {
    return Object.fromEntries(byAge(Object.entries(values || {})
      .filter(([, scan]) => isFreshScan(scan, now))).slice(0, 50));
  }

  async function save({ record, key }) {
    const zone = record.outcome === "QUARANTINE" ? zoneKeys[0] :
      record.outcome === "WARNING_BANNER" ? zoneKeys[1] : null;
    const keys = ["cacheRevision"];
    if (key) keys.push("scanResultsByEmail");
    if (zone) keys.push(zone);
    const data = await local.get(keys);
    if (record.cacheRevision !== (data.cacheRevision ?? 0)) return { stale: true };
    const now = Date.now();
    const patch = {};
    if (key) {
      const scan = { ...record, engineVersion: chrome.runtime.getManifest().version, ts: now };
      const others = data.scanResultsByEmail || {};
      delete others[key];
      patch.scanResultsByEmail = scans({ [key]: scan, ...others }, now);
      patch.lastScan = scan;
    }
    if (zone) {
      const { email, subject, score, verdict } = record;
      const dedupeKey = key || JSON.stringify([email, subject]);
      const entry = { dedupeKey, email, subject, score, verdict, ts: now };
      patch[zone] = [entry, ...(data[zone] || []).filter(item =>
        item.dedupeKey !== dedupeKey && recent(item.ts, now))].slice(0, 50);
    }
    if (Object.keys(patch).length) await local.set(patch);
    return { stale: false };
  }

  async function changeTrust({ email, messageKey, enabled }) {
    const { contactWhitelist = [], trustedMessageOverrides = [], scanResultsByEmail = {}, cacheRevision = 0 } =
      await local.get(["contactWhitelist", "trustedMessageOverrides", "scanResultsByEmail", "cacheRevision"]);
    const trustedEmail = String(email || "").trim().toLowerCase();
    const patch = { cacheRevision: cacheRevision + 1, scanResultsByEmail, lastScan: null };
    if (messageKey) {
      const updated = trustedMessageOverrides.filter(key => key !== messageKey);
      if (enabled) updated.push(messageKey);
      patch.trustedMessageOverrides = updated.slice(-50);
    } else {
      if (!trustedEmail || (enabled && !validEmail(trustedEmail))) throw Error("Missing sender");
      const updated = contactWhitelist.filter(item => item.toLowerCase() !== trustedEmail);
      if (enabled) updated.push(trustedEmail);
      patch.contactWhitelist = updated;
      delete scanResultsByEmail[trustedEmail]; // Legacy entries
    }
    for (const [key, scan] of Object.entries(scanResultsByEmail)) {
      const affected = messageKey ? scan.messageTrustKey === messageKey ||
        (scan.isTrustedMessage && !patch.trustedMessageOverrides.includes(scan.messageTrustKey)) :
        [scan.email, scan.scanCacheKeyEmail].some(address => address?.toLowerCase() === trustedEmail);
      if (affected) delete scanResultsByEmail[key];
    }
    await local.set(patch);
  }

  async function clear(full) {
    const { cacheRevision = 0 } = await local.get("cacheRevision");
    const keys = ["lastScan", "scanResultsByEmail", "lastScanError"];
    if (full) keys.push("senderFirstSeen", ...Object.keys(await local.get(null)).filter(lookup));
    await local.set({ cacheRevision: cacheRevision + 1 });
    await local.remove(keys);
  }

  async function cleanup() {
    const data = await local.get(null);
    const now = Date.now();
    const remove = [];
    const patch = {};
    const keep = [];
    for (const [key, value] of Object.entries(data)) {
      if (!lookup(key)) continue;
      if (!value || cachedLookupExpired(value, now)) remove.push(key);
      else keep.push([key, value]);
    }
    remove.push(...byAge(keep).slice(500).map(([key]) => key));
    for (const key of ["lastScan", "lastScanError"]) {
      if (key in data && !isFreshScan(data[key], now)) remove.push(key);
    }
    if (data.senderFirstSeen) patch.senderFirstSeen = history(data.senderFirstSeen, now);
    if (data.scanResultsByEmail) patch.scanResultsByEmail = scans(data.scanResultsByEmail, now);
    for (const zone of zoneKeys) {
      if (data[zone]) patch[zone] = data[zone].filter(item => recent(item.ts, now)).slice(0, 50);
    }
    if (remove.length) await local.remove(remove);
    if (Object.keys(patch).length) await local.set(patch);
  }

  async function deleteZone({ zone, dedupeKey, clearAll }) {
    if (!zoneKeys.includes(zone)) throw Error("Invalid zone");
    const data = await local.get(zone);
    await local.set({ [zone]: clearAll ? [] : (data[zone] || []).filter(item => item.dedupeKey !== dedupeKey) });
  }
  const handlers = new Map([
    ["STORE_SCAN", save], ["CHANGE_TRUST", changeTrust], ["DELETE_ZONE", deleteZone],
    ["CLEAR_SCAN_CACHE", () => clear(true)], ["CLEAR_PROVIDER_RESULTS", () => clear(false)]
  ]);
  return {
    firstSeen, saveLookup, cleanup: () => enqueue(cleanup),
    handle(message) {
      const handler = handlers.get(message.type);
      if (handler) return enqueue(() => handler(message));
    }
  };
})();
