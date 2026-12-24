const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { study, plan, compare, interval } = require("../tools/mailbox-study");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-study-"));
const cases = [
  { id: "A", label: "legitimate", provider: "gmail" },
  { id: "B", label: "phishing", provider: "outlook" },
];
const save = (id, score, outcome, reportId = id, scanId = id) =>
  fs.writeFileSync(
    path.join(folder, id + ".json"),
    JSON.stringify({
      product: "A.E.G.I.S.",
      mailProvider: id === "A" ? "gmail" : "outlook",
      version: require("../manifest.json").version,
      score,
      outcome,
      reportId,
      scanId,
      subject: "private-subject",
      scanDurationMs: 24,
      coverage: { mode: "full" },
    }),
  );
try {
  assert.deepEqual(interval(0, 50), [0, 0.071348]);
  assert.equal(interval(0, 0), null);
  assert(interval(0, 380)[1] > 0.01);
  assert(interval(0, 381)[1] < 0.01);
  assert.throws(() => plan([cases[0], cases[0]]));
  assert.throws(() => plan([{ ...cases[0], id: "../private" }]));
  assert.equal(study(cases, folder).complete, false);
  save("A", 75, "WARNING_BANNER");
  save("B", 89, "SAFE_INBOX");
  const result = study(cases, folder);
  assert(result.complete);
  const prior = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-prior-"));
  try {
    assert.throws(() => compare(cases, prior, "1.43.0", folder), /Both runs/);
    for (const c of cases) {
      const r = JSON.parse(fs.readFileSync(path.join(folder, c.id + ".json")));
      Object.assign(r, { version: "1.43.0", outcome: "SAFE_INBOX", score: 93 });
      fs.writeFileSync(path.join(prior, c.id + ".json"), JSON.stringify(r));
    }
    const delta = compare(cases, prior, "1.43.0", folder).paired;
    assert.deepEqual(delta.gmail.warningOrQuarantine.falseAlarms.introduced, [
      "A",
    ]);
    assert.deepEqual(delta.all.quarantineOnly.misses.persistent, ["B"]);
    save("B", 20, "QUARANTINE");
    assert.deepEqual(
      compare(cases, prior, "1.43.0", folder).paired.outlook.quarantineOnly
        .misses.resolved,
      ["B"],
    );
  } finally {
    for (const f of fs.readdirSync(prior)) fs.unlinkSync(path.join(prior, f));
    fs.rmdirSync(prior);
  }
  assert.equal(result.all.warningOrQuarantine.fp, 1);
  assert.equal(result.all.quarantineOnly.fp, 0);
  assert.equal(result.outlook.warningOrQuarantine.fn, 1);
  assert.equal(result.gmail.warningOrQuarantine.recall, null);
  assert.equal(result.all.p95ReportedMs, 24);
  assert(!JSON.stringify(result).includes("private-subject"));
  save("B", 20, "QUARANTINE", "A");
  assert.throws(() => study(cases, folder), /duplicate/);
  save("B", 20, "QUARANTINE", "B", "A");
  assert.throws(() => study(cases, folder), /duplicate/);
  save("B", 20, "SAFE_INBOX");
  assert.throws(() => study(cases, folder), /invalid decision/);
  console.log(
    "PASS  study counts, duplicate checks, incomplete runs, versioned outcomes and privacy",
  );
} finally {
  for (const file of fs.readdirSync(folder))
    fs.unlinkSync(path.join(folder, file));
  fs.rmdirSync(folder);
}
