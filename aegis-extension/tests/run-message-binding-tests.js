const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { workerHarness } = require("./worker-harness");
const { selectOutlookMessageCandidate: select } = require("../lib/outlookHeaderAuth");
const mailbox = address => ({ emailAddress: { address } });
const record = { subject: "Weekly report", id: "AAQfixture001", sender: mailbox("delegate@example.test"),
  from: mailbox("office@example.test") };

test("An exact subject cannot override contrary identity or missing sender data", () => {
  const choose = (row, sender) => select([row], record.subject, sender).message;
  assert.equal(choose(record, "other@example.test"), null);
  assert.equal(choose({ ...record, sender: null, from: null }, "office@example.test"), null);
  assert.equal(choose(record, "delegate@example.test"), record);
  assert.equal(choose(record, "OFFICE@example.test"), record);
  assert.equal(choose(record, ""), null);
  assert.equal(select([record, { ...record, id: "AAQfixture002" }], record.subject, "office@example.test").message, null);
});

test("Graph responses must still correspond to the open message after selection", async () => {
  let row = record;
  const { context } = workerHarness({ outlookDeepVerificationEnabled: true },
    async () => ({ ok: true, status: 200, json: async () => row }));
  context.getOutlookAuthToken = async () => "mock";
  const read = () => context.fetchOutlookMessageDetails(record.id, record.subject, "office@example.test");
  assert.equal((await read()).fromEmail, "office@example.test");
  for (const change of [{ subject: "A different message" }, { id: "AAQfixture002" },
    { from: mailbox("other@example.test") }]) {
    row = { ...record, ...change };
    const result = await read();
    assert.equal(result.senderEmail, null);
    assert.equal(result.authentication.available, false);
  }
});

// Use only pure extraction/trust helpers, without starting the webmail observer.
function contentHarness(data = {}) {
  const code = fs.readFileSync(path.join(__dirname, "../content.js"), "utf8");
  const context = vm.createContext({
    isOutlook: true, location: { hostname: "outlook.live.com", origin: "https://outlook.live.com" },
    chrome: { storage: { local: { get: async () => data } }, runtime: { getManifest: () => ({ version: "1.43.5" }) } }
  });
  vm.runInContext(code.slice(code.indexOf("function normalizeSubject"), code.indexOf("async function getCachedScanResult"))
    + code.slice(code.indexOf("function getTrustedMessageKey"), code.indexOf("async function logToZone")), context);
  return context;
}

test("Unresolved Outlook trust is bound to both message and mailbox, never to a legacy subject", async () => {
  const email = "unresolved-outlook:Weekly report";
  const data = { trustedMessageOverrides: [email.toLowerCase() + "|weekly report"] };
  const context = contentHarness(data);
  const a = { email, subject: record.subject, outlookMessageId: record.id, outlookAccount: "a@example.test" };
  const key = item => context.getTrustedMessageKey(item);
  const trusted = async item => (await context.getTrustState(email, record.subject, true, item)).isTrustedMessage;
  assert.equal(await trusted(a), false);
  data.trustedMessageOverrides.push(key(a));
  assert.equal(await trusted(a), true);
  assert.equal(await trusted({ ...a, outlookMessageId: record.id + "B" }), false);
  assert.equal(await trusted({ ...a, outlookAccount: "b@example.test" }), false);
  assert.equal(key({ ...a, outlookMessageId: null }), null);
  assert.equal(key({ ...a, outlookAccount: null }), null);
  data.trustedMessageOverrides = [];
  assert.equal(await trusted(a), false);
});

test("Only complete Graph metadata pages on the expected endpoint can establish a unique match", async () => {
  const next = "https://graph.microsoft.com/v1.0/me/messages?$skip=10";
  const choose = async (continuation, page) => {
    const seen = [];
    const { context } = workerHarness({}, async url => {
      seen.push(url);
      return { ok: true, status: 200, json: async () => seen.length === 1
        ? { value: [record], "@odata.nextLink": continuation } : page };
    });
    const { id } = await context.resolveOutlookMessageIdByMetadata("fixture", record.subject, "office@example.test");
    return { id, calls: seen.length };
  };
  assert.deepEqual(await choose(next, { value: [] }), { id: record.id, calls: 2 });
  assert.equal((await choose(next, { value: [{ ...record, id: "AAQfixture002" }] })).id, null);
  assert.equal((await choose(next, {})).id, null);
  assert.deepEqual(await choose("https://other.example.test/next", { value: [] }), { id: null, calls: 1 });
});
