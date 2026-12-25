// Execute the real classic MV3 scripts with disposable storage and no network.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function workerHarness(seed = {}, transport, root = path.resolve(__dirname, "..")) {
  const data = structuredClone(seed);
  const listeners = {};
  const local = {
    async get(keys) {
      if (keys == null) return structuredClone(data);
      return structuredClone(Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])));
    },
    async set(patch) { Object.assign(data, structuredClone(patch)); },
    async remove(keys) { for (const key of [].concat(keys)) delete data[key]; }
  };
  const runtime = {
    getManifest: () => require(path.join(root, "manifest.json")),
    getURL: file => "chrome-extension://fixture/" + file,
    onMessage: { addListener(fn) { listeners.internal = fn; } },
    onMessageExternal: { addListener(fn) { listeners.external = fn; } }
  };
  const context = vm.createContext({
    console, crypto, performance, setTimeout, clearTimeout, AbortController, URL, URLSearchParams,
    fetch: transport || (async () => { throw Error("Unexpected request"); }),
    chrome: { runtime, storage: { local }, alarms: { create() {}, onAlarm: { addListener(fn) { listeners.alarm = fn; } } } }
  });
  function run(file) {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    vm.runInContext(src, context, { filename: file });
  }
  context.importScripts = (...files) => files.forEach(run);
  run("background.js");
  const send = (kind, message, sender = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("No reply for " + message.type)), 3000);
    listeners[kind](message, sender, value => {
      clearTimeout(timer);
      resolve(structuredClone(value));
    });
  });
  return { data, context, send, listeners };
}
module.exports = { workerHarness };
