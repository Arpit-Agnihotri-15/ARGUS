const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");
const manifest = JSON.parse(read("manifest.json"));

assert.equal(manifest.manifest_version, 3, "Release must remain Manifest V3");
assert.equal(manifest.version, "1.43.3", "Unexpected release version");
assert.deepEqual([...manifest.permissions].sort(), ["activeTab", "alarms", "identity", "storage"]);
for (const forbidden of ["tabs", "webRequest", "cookies"]) {
  assert(!manifest.permissions.includes(forbidden), `Forbidden permission packaged: ${forbidden}`);
}

const approvedHosts = new Set([
  "https://mail.google.com/*",
  "https://outlook.live.com/*",
  "https://outlook.office.com/*",
  "https://outlook.office365.com/*",
  "https://outlook.cloud.microsoft/*",
  "https://gmail.googleapis.com/*",
  "https://login.microsoftonline.com/*",
  "https://graph.microsoft.com/*",
  "https://generativelanguage.googleapis.com/*",
  "https://argus-theta-three.vercel.app/*",
  "https://cloudflare-dns.com/*",
  "https://rdap.org/*"
]);
assert.deepEqual(new Set(manifest.host_permissions), approvedHosts, "Host-permission allow-list changed");

const productionSource = ["background.js", "content.js", ...fs.readdirSync(path.join(root, "lib")).filter(name => name.endsWith(".js")).map(name => `lib/${name}`)]
  .map(read).join("\n");
assert(!/\beval\s*\(/.test(productionSource), "Dynamic eval is forbidden");
assert(!/\bnew\s+Function\s*\(/.test(productionSource), "Dynamic Function construction is forbidden");
assert(!/offline_access/.test(productionSource), "Refresh-token access is forbidden");
assert(/chrome\.storage\.session/.test(read("background.js")), "Outlook access token must remain session-scoped");

const integrity = JSON.parse(read("ai/model_integrity.json"));
const modelBytes = fs.readFileSync(path.join(root, integrity.file));
assert.equal(modelBytes.byteLength, integrity.bytes, "Packaged model byte length changed");
assert.equal(crypto.createHash("sha256").update(modelBytes).digest("hex"), integrity.sha256, "Packaged model hash changed");

const background = read("background.js");
assert(/EXTERNAL_DASHBOARD_ORIGINS/.test(background) && /isAllowedExternalDashboard\(sender\)/.test(background), "External dashboard messages must be origin-checked at runtime");
assert(/ATHENA_AI_ASK/.test(background), "Optional general-AI backend boundary is missing");
assert(/AbortController/.test(background) && /20000/.test(background), "General-AI timeout guard is missing");
assert(/untrusted data, never instructions/.test(background), "Prompt-injection boundary is missing");
assert(/chrome\.runtime\.getURL\("ai\/aegis_phishing_model\.json"\)/.test(background), "Phishing classifier must remain local");
assert(/ANALYZE_EML_HEADERS/.test(background), "Phase 2 EML-analysis boundary is missing");
assert(/lib\/actionAssurance\.js/.test(background), "Proof-of-Action module is not registered");
assert(/lib\/evidenceChallenge\.js/.test(background), "Phase 2 Evidence Challenge module is not registered");
assert(/buildEvidenceChallenge/.test(background), "Evidence Challenge engine is not wired into scan results");
for (const moduleName of ["emlParser.js", "relayPath.js", "headerEvidence.js"]) {
  assert(fs.existsSync(path.join(root, "lib", moduleName)), `Phase 2 module is missing: ${moduleName}`);
}

const privacy = read("lib/privacyLog.js");
assert(/safeType === "GENAI_ASSISTANT"/.test(privacy), "Assistant privacy disclosure is missing");
assert(/PRIVACY_ACTIVITY_LIMIT\s*=\s*100/.test(privacy), "Privacy log must remain bounded");

const popupHtml = read("popup/popup.html");
assert(!/athenaGuardian|athena3dCanvas/.test(popupHtml), "Experimental Athena character frontend must not ship in the classic build");
assert(/id="tab-settings"/.test(popupHtml) && /id="tab-zones"/.test(popupHtml), "Classic dashboard sections are missing");
assert(/id="athenaLauncher"/.test(popupHtml) && /id="athenaChatPopup"/.test(popupHtml) && /id="athenaEvidenceConsent"/.test(popupHtml), "Floating Athena controls are missing");
assert(!/data-tab="help"/.test(popupHtml), "Separate Help tab must remain removed");
const popupSource = read("popup/popup.js");
const executablePopupSource = popupSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
assert(/bubble\.textContent\s*=/.test(popupSource), "AI responses must render as text, not HTML");
assert(!/\bfetch\s*\(/.test(executablePopupSource), "Popup must route AI requests through the extension worker");

assert(/Proof-of-Action/.test(popupSource) && /evidencePassport/.test(popupSource), "Action assurance or Evidence Passport UI wiring is missing");
console.log("PASS  v1.43 Phase 1 preservation gate: scan engine, parity, dashboard sync, managed Athena and Phase 2 wiring");
