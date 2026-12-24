#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// Chrome content scripts and importScripts() execute classic scripts in one
// shared global scope. Node's normal require() isolates modules and therefore
// cannot catch duplicate top-level const/let declarations. Load the production
// order into one VM context so service-worker registration failures are caught
// before packaging.
const projectRoot = path.resolve(__dirname, "..");
const context = { console };
vm.createContext(context);

for (const relativePath of [
  "lib/levenshtein.js",
  "lib/uts39-data.js",
  "lib/confusables.js",
  "lib/senderIdentity.js",
  "lib/trustScore.js",
  "lib/linkAnalysis.js",
  "lib/attachmentAnalysis.js"
]) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, relativePath), "utf8"), context, { filename: relativePath });
}

const score = vm.runInContext('checkTyposquat("xn--pypal-4ve.com").score', context);
assert(score >= 0.99, "shared-scope UTS #39 functions must remain usable after loading");
console.log("PASS  Chrome-style shared script scope and UTS #39 execution");

// Also execute background.js with minimal Chrome API stubs. This follows the
// real importScripts() order and catches registration-time failures before an
// unpacked build reaches chrome://extensions.
const workerContext = {
  console,
  performance,
  fetch: async () => ({ ok: false }),
  URL,
  setTimeout,
  clearTimeout,
  chrome: {
    storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
    runtime: { onMessage: { addListener: () => {} } },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } }
  }
};
vm.createContext(workerContext);
workerContext.importScripts = (...relativePaths) => {
  for (const relativePath of relativePaths) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, relativePath), "utf8"), workerContext, { filename: relativePath });
  }
};
vm.runInContext(fs.readFileSync(path.join(projectRoot, "background.js"), "utf8"), workerContext, { filename: "background.js" });
console.log("PASS  complete background service-worker registration simulation");

const missing = {stats:{spfStatus:"unknown",dmarcStatus:"unknown",senderDomainAgeDays:null},
 scanCoverage:{mode:"full",completed:["SPF/DMARC posture","Sender-domain age","Links"],unavailable:[]}}
workerContext.reconcileDomainCoverage(missing,false)
assert.equal(missing.scanCoverage.mode,"partial")
assert.equal(missing.scanCoverage.unavailable.length,3)
assert.equal(missing.scanCoverage.completed.join(","),"Links")
const otp={stats:{spfStatus:"fail",dmarcStatus:"none",senderDomainAgeDays:null},
 scanCoverage:{mode:"full",completed:[],unavailable:[]}}
workerContext.reconcileDomainCoverage(otp,true)
assert.equal(otp.scanCoverage.skipped.length,1)
assert.equal(otp.scanCoverage.unavailable.length,0)
assert(workerContext.cachedLookupExpired({ts:0,value:{}},60000))
assert(!workerContext.cachedLookupExpired({ts:0,value:{}},59999))
assert(!workerContext.cachedLookupExpired({ts:0,value:{dkimSpfPass:false,domainAgeDays:0,dmarc:{published:false}}},60000))
console.log("PASS  domain coverage, optional OTP skip and bounded retry after lookup failure")
