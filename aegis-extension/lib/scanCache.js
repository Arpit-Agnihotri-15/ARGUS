// Read policy shared by the popup, webmail scripts and service worker.
function isFreshScan(scan, now = Date.now()) {
  const age = now - scan?.ts;
  const limit = scan?.scanCoverage?.retryDomainChecks ? 60000 : 6 * 3600000;
  return Number.isFinite(scan?.ts) && age >= 0 && age < limit;
}
