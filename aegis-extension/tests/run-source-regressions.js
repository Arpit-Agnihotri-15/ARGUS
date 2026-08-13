#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(path.resolve(__dirname, "../content.js"), "utf8");
const match = source.match(/async function processOpenMessage\(sender, force = false\) \{([\s\S]*?)\nasync function processOpenMessageInner/);
assert(match, "processOpenMessage() must exist");
assert(
  /const\s*\{[^}]*\bsubject\b[^}]*\}\s*=\s*sender/.test(match[1]),
  "processOpenMessage() must declare sender.subject before the Outlook cache lookup"
);
assert(
  /getCachedScanResult\(email, subject\)/.test(match[1]),
  "Outlook cache lookup must remain subject-aware"
);
console.log("PASS  Outlook subject-cache scope regression");

assert(/function findOutlookReadingPaneViaBody\(\)/.test(source), "Outlook Search/compact body fallback must exist");
assert(/resolved via tier 5/.test(source), "Outlook Search/compact fallback must be wired into pane detection");
console.log("PASS  Outlook Search/compact reading-pane fallback regression");

const background = fs.readFileSync(path.resolve(__dirname, "../background.js"), "utf8");
const popup = fs.readFileSync(path.resolve(__dirname, "../popup/popup.js"), "utf8");
assert(/scanDurationMs/.test(background) && /scanCoverage/.test(background), "scan duration and coverage metadata must be produced");
assert(/function exportScanReport/.test(popup), "scan report export must remain available");
assert(/function renderScanFailure/.test(popup), "visible retryable scan failure UI must remain available");
assert(/function removeTrust/.test(popup), "direct reversible trust control must remain available");
console.log("PASS  v0.23 coverage, recovery, trust and report controls regression");
