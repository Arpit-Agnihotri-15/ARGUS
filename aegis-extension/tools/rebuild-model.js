// Reproduce a conservative cleanup of the published model, without refitting weights.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const sourceCommit = "3d117f0ef419516a0e2c07f81abc808c86cc06ee";
const file = "ai/aegis_phishing_model.json";
const source = execFileSync(
  "git",
  ["show", sourceCommit + ":aegis-extension/" + file],
  { cwd: root, maxBuffer: 4000000 },
);
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
assert.equal(
  sha(source),
  "d1c769086474ee1f4ef34684e6b9c1f2d8b76db01e986ae7f51798698756abcd",
);
const m = JSON.parse(source);
assert.equal(m.features.length, 20000);
const base = 12000;
const terms = new Set(m.features.map((f) => f.term));
const reachable = /^[a-z0-9_]{2,}( [a-z0-9_]{2,}){0,2}$/;
const features = m.features.filter(({ term }, i) => {
  if (i < base) return true;
  const stem = term.replace(/ [a-f0-9]{1,5}$/, "");
  return reachable.test(term) && !(term !== stem && terms.has(stem));
});
assert(features.every((f) => reachable.test(f.term)));
assert.equal(new Set(features.map((f) => f.term)).size, features.length);
delete m.evaluation;
delete m.tokenizerConfig;
m.tokenizer.ngramRange = [1, 3];
m.features = features;
m.limitations = [
  "Historical base model with manually weighted additions. Original training split unverified.",
  "Language signal only. See the independent evaluation for scope and limitations.",
];
const bytes = JSON.stringify(m);
const integrity = {
  file,
  sha256: sha(bytes),
  bytes: Buffer.byteLength(bytes),
  sourceCommit,
  baseFeatures: base,
  supplementaryFeatures: features.length - base,
  removed: 20000 - features.length,
};
for (const [name, content] of [
  [file, bytes],
  ["ai/model_integrity.json", JSON.stringify(integrity, null, 2) + "\n"],
]) {
  const target = path.join(root, name);
  if (process.argv.includes("--write")) fs.writeFileSync(target, content);
  else
    assert.equal(
      sha(fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n")),
      sha(content),
      name + " differs from reproducible build",
    );
}
console.log(integrity);
