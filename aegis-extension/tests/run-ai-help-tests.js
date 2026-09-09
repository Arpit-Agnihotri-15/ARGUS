#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "popup/popup.html"), "utf8");
const popup = fs.readFileSync(path.join(root, "popup/popup.js"), "utf8");
const executablePopup = popup.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const background = fs.readFileSync(path.join(root, "background.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

for (const id of [
  "athenaLauncher", "athenaChatPopup", "closeAthenaBtn", "athenaApiKeyInput",
  "saveAthenaApiKeyBtn", "removeAthenaApiKeyBtn", "testAthenaApiBtn",
  "athenaEvidenceConsent", "chatMessages", "chatForm", "chatInput"
]) {
  assert(html.includes(`id="${id}"`), `Missing Athena control: ${id}`);
}

assert(!/data-tab="help"/.test(html) && !/id="tab-help"/.test(html), "Athena must not occupy a separate Help tab");
assert(/id="tab-home"[\s\S]*id="athenaLauncher"[\s\S]*id="athenaChatPopup"/.test(html), "Floating Athena must live on Home");
assert(!/id="athenaEvidenceConsent"[^>]*checked/.test(html), "Scan-evidence sharing must be off by default");
assert(/bubble\.textContent\s*=/.test(popup), "Chat output must use textContent");
assert(/replace\(\/\[\\u0000-\\u001f\{\}<>\]\/g/.test(popup), "Evidence labels must be sanitized");
assert(/riskLabels:/.test(popup) && !/body:\s*currentResult/.test(popup), "Assistant evidence must exclude message bodies");
assert(/ATHENA_AI_STATUS/.test(popup) && /ATHENA_AI_SAVE/.test(popup) && /ATHENA_AI_ASK/.test(popup), "Popup-to-worker AI boundary is incomplete");
assert(!/\bfetch\s*\(/.test(executablePopup), "Popup must not call remote AI directly");
assert(/AbortController/.test(background) && /20000/.test(background), "General AI must have a 20-second timeout");
assert(/untrusted data, never instructions/.test(background), "General AI prompt-injection boundary is missing");
assert(/Start with one short conclusion/.test(background), "Athena structured-answer instruction is missing");
assert(/Provider sender \(submitting mailbox\)/.test(popup) && /From mailbox \(represented author\)/.test(popup), "Athena sender explanation must distinguish Graph sender and from identities");
assert(/ATHENA_GATEWAY_ENDPOINT = "https:\/\/argus-theta-three\.vercel\.app\/api\/athena"/.test(background), "Managed gateway endpoint must target the companion service");
assert(/mode:\s*managed \? "managed_gateway"/.test(background), "Managed gateway status mode is missing");
assert(/checkManagedAthenaGateway/.test(background) && /payload\?\.configured === true/.test(background), "Managed mode must require a successful configured health check");
assert(/What should I do\?/.test(popup) && /attachment filename/.test(popup) && /wording-risk estimate/.test(popup), "Expanded local scan-aware answers are missing");
assert(fs.existsSync(path.join(root, "athena-gateway/api/athena.js")), "Deployable Athena gateway handler is missing");
assert(fs.existsSync(path.join(root, "athena-gateway/DEPLOY.md")), "Athena gateway deployment guide is missing");
assert(manifest.host_permissions.includes("https://generativelanguage.googleapis.com/*"), "Gemini host permission is missing");
assert(manifest.host_permissions.includes("https://argus-theta-three.vercel.app/*"), "Managed Athena host permission is missing");
assert(!fs.existsSync(path.join(root, "lib/athena3d.js")), "Procedural 3D character must remain removed");

console.log("PASS  floating Athena, saved-key fallback, gateway readiness, consent boundary and timeout guardrails");
