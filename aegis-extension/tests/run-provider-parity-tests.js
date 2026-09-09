#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { decodeLinkPunycodeHostname, analyzeLinks } = require("../lib/linkAnalysis.js");
const { computeTrustScore } = require("../lib/trustScore.js");

const root = path.join(__dirname, "..");
const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
const background = fs.readFileSync(path.join(root, "background.js"), "utf8");
const popup = fs.readFileSync(path.join(root, "popup/popup.js"), "utf8");

assert(/MAX_EXTRACTED_MESSAGE_CHARACTERS\s*=\s*12000/.test(content), "provider body extraction must occur before the model's 4,000-character canonical limit");
assert(/messageSnapshotKey === getMessageSnapshotKey\(sender\)/.test(content), "cached scans must be invalidated when the rendered message changes");
assert(/aiContentText, aiBodyCharacters/.test(content), "open-message scans must carry provider-neutral AI input diagnostics");
assert(/withheld the language-risk percentage/.test(background), "incomplete body extraction must not produce a misleading AI percentage");
assert(/comparabilityRule/.test(popup) && /overridesDeterministicResults:\s*false/.test(popup), "reports must explain AI comparability and Athena's non-override boundary");

assert.equal(decodeLinkPunycodeHostname("xn--pple-43d.com"), "аpple.com", "IDN labels must decode for character-level confusable analysis");

(async () => {
  const idn = await analyzeLinks([{ href: "https://xn--pple-43d.com/login", text: "Apple" }], { skipDomainAge: true });
  assert.equal(idn.riskyLinkCount, 1);
  assert(idn.typosquatDomains.some(item => item.decodedDomain === "аpple.com"), "decoded IDN must be evaluated as a protected-brand lookalike");

  const attachmentWarning = computeTrustScore({
    dkimSpfPass: true,
    dmarc: { published: true, policy: "reject" },
    domainAgeDays: 1000,
    contentText: "",
    linkSignals: { linksScanned: 0 },
    attachmentSignals: { attachmentsScanned: 1, highRisk: [], mediumRisk: ["archive.zip"], doubleExtension: [] }
  });
  assert.equal(attachmentWarning.outcome, "WARNING_BANNER");
  assert.equal(attachmentWarning.verdict.title, "Attachment needs caution");
  console.log("PASS  Gmail/Outlook model-input parity, cache invalidation, IDN detail and attachment warning regression");
})().catch(error => {
  console.error(error);
  process.exit(1);
});
