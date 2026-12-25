const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { workerHarness } = require("./worker-harness");
const code = fs.readFileSync(require.resolve("../content.js"), "utf8");
const day = 86400000;
const email = "office@example.test";
const subject = "Weekly report";
const sender = id => ({ email, subject, outlookAccount: "a@example.test", outlookMessageId: "AAQfixture" + id,
  links: [{ href: "https://example.test/" + id }], aiContentText: "Here are the weekly notes." });
function fixture(seed) {
  const worker = workerHarness(seed);
  const { context, send } = worker;
  context.isOutlook = true;
  context.location = { hostname: "outlook.live.com" };
  context.chrome.runtime.sendMessage = msg => send("internal", msg);
  vm.runInContext(code.slice(code.indexOf("function normalizeSubject"), code.indexOf("\n}", code.indexOf("async function getCachedScanResult")) + 2)
    + code.slice(code.indexOf("function getTrustedMessageKey"), code.indexOf("// ---------- UI: segmented score bar")), context);
  const save = (id, revision = 0) => context.storeResultForEmail(email, subject, {
    email, subject, score: 48, outcome: "WARNING_BANNER", scanId: crypto.randomUUID(),
    scanCacheKeyEmail: email, cacheRevision: revision, messageTrustKey: context.getTrustedMessageKey(sender(id))
  }, sender(id));
  return { ...worker, save };
}

test("Simultaneous sender lookups survive, expire after 30 days and exclude unresolved senders", async () => {
  const { context, data } = workerHarness({ senderFirstSeen: { "old@example.test": Date.now() - day * 31 } });
  await Promise.all(Array.from({ length: 20 }, (_, n) => context.getSenderFirstSeenDays("u" + n + "@example.test")));
  await context.getSenderFirstSeenDays("unresolved-outlook:Weekly report");
  assert.equal(Object.keys(data.senderFirstSeen).length, 20);
  assert.equal(data.senderFirstSeen["old@example.test"], undefined);
  assert.equal(data.senderFirstSeen["u0@example.test"] > 0, true);
  data.senderFirstSeen[email] = Date.now() - day * 2;
  assert.equal(await context.getSenderFirstSeenDays(email), 2);
});

test("Overlapping messages from one sender keep independent results and zone entries", async () => {
  const { context, data, save } = fixture();
  await Promise.all(Array.from({ length: 8 }, (_, n) => save(n)));
  assert.equal(Object.keys(data.scanResultsByEmail).length, 8);
  assert.equal(data.moderateZoneLog.length, 8);
  const a = sender(0);
  const get = item => context.getCachedScanResult(email, subject, item);
  assert(await get(a));
  assert.equal(await get({ ...a, links: sender(3).links }), null);
  assert.equal(await get({ ...a, outlookAccount: "b@example.test" }), null);
  for (const entry of Object.values(data.scanResultsByEmail)) entry.ts = Date.now() - 6 * 3600000;
  assert.equal(await get(a), null);
});

test("Housekeeping removes only owned expired records and bounds sender history", async () => {
  const old = { ts: Date.now() - 32 * day };
  const seed = { unrelated: old, lastScan: old, lastScanError: old, "domain:example.test": old,
    "linkAge:example.test": { ts: Date.now(), value: 0 }, dangerZoneLog: [old, { ts: Date.now() }],
    senderFirstSeen: Object.fromEntries(Array.from({ length: 550 }, (_, n) => ["u" + n + "@example.test", Date.now()])) };
  const { data, listeners } = workerHarness(seed);
  await listeners.alarm({ name: "cache-cleanup" });
  assert.deepEqual(data.unrelated, old);
  assert(!data.lastScan && !data.lastScanError && !data["domain:example.test"]);
  assert.equal(data["linkAge:example.test"].value, 0);
  assert.equal(data.dangerZoneLog.length, 1);
  assert.equal(Object.keys(data.senderFirstSeen).length, 500);
});

test("Trust invalidation and cache clearing reject late results and preserve separate logs and settings", async () => {
  const { send, save, data, context } = fixture({ dashboardSharingEnabled: true, "domain:example.test": {},
    "linkAge:example.test": {}, privacyActivityLog: [{ type: "LOCAL_SCAN" }], senderFirstSeen: { [email]: Date.now() } });
  await save(1);
  assert((await send("internal", { type: "CHANGE_TRUST", email, enabled: true })).ok);
  assert.deepEqual(data.contactWhitelist, [email]);
  assert.equal(Object.keys(data.scanResultsByEmail).length, 0);
  await save(2, 0);
  assert(!data.lastScan);
  await save(3, data.cacheRevision);
  assert(data.lastScan);
  const revision = data.cacheRevision;
  assert((await send("internal", { type: "CLEAR_SCAN_CACHE" })).ok);
  await save(4, revision);
  await context.setCached("domain:example.test", {}, revision);
  await context.getSenderFirstSeenDays(email, revision);
  for (const key of ["domain:example.test", "linkAge:example.test", "lastScan", "scanResultsByEmail", "senderFirstSeen"]) {
    assert.equal(data[key], undefined, key);
  }
  assert.equal(data.dashboardSharingEnabled, true);
  assert.deepEqual(data.contactWhitelist, [email]);
  assert.equal(data.moderateZoneLog.length, 2);
  assert.equal(data.privacyActivityLog.length, 1);
});

test("Removing an exception affects the selected ID only, and zone deletion uses a stable key", async () => {
  const { context, data, save, send } = fixture();
  const key = id => context.getTrustedMessageKey(sender(id));
  const trust = (id, enabled) => send("internal", { type: "CHANGE_TRUST", messageKey: key(id), enabled });
  await Promise.all([trust(1, true), trust(2, true)]);
  await save(1, data.cacheRevision);
  const dedupeKey = data.moderateZoneLog[0].dedupeKey;
  await save(2, data.cacheRevision);
  await trust(1, false);
  assert.deepEqual(data.trustedMessageOverrides, [key(2)]);
  assert.equal(Object.values(data.scanResultsByEmail).length, 1);
  assert.equal(Object.values(data.scanResultsByEmail)[0].messageTrustKey, key(2));
  await send("internal", { type: "DELETE_ZONE", zone: "moderateZoneLog", dedupeKey });
  assert.equal(data.moderateZoneLog.length, 1);
  assert.notEqual(data.moderateZoneLog[0].dedupeKey, dedupeKey);
  assert.equal((await send("internal", { type: "DELETE_ZONE", zone: "trustedMessageOverrides", clearAll: true })).ok, false);
  assert((await send("internal", { type: "CLEAR_PROVIDER_RESULTS" })).ok);
  assert.equal(data.scanResultsByEmail, undefined);
  assert.deepEqual(data.trustedMessageOverrides, [key(2)]);
});

test("A stale or undated scan cannot be returned to the dashboard even with consent", async () => {
  const { data, send, save } = fixture({ dashboardSharingEnabled: true });
  await save(1);
  const read = async () => (await send("external", { type: "GET_SCANS" },
    { url: "https://argus-theta-three.vercel.app/" })).telemetry.lastScan;
  assert(await read());
  data.lastScan.scanCoverage = { retryDomainChecks: true };
  data.lastScan.ts = Date.now() - 60001;
  assert.equal(await read(), null);
  delete data.lastScan.ts;
  assert.equal(await read(), null);
});
