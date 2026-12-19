const UCSC_TEST_CASES = [
  {
    id: "TC-01",
    scenario: "Internal email sends 100+ generic 'Notice' emails in 1 minute",
    layer: "M0 / M4",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-02",
    scenario:
      "Email contains a legitimate Google Sites link with benign syllabus content",
    layer: "M1",
    verdict: "PASSED",
    type: "clean",
  },
  {
    id: "TC-03",
    scenario:
      "Google Sites link with JavaScript immediately redirecting to external IP",
    layer: "M1",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-04",
    scenario:
      "Landing page visually matches UCSC IdP but host is login.ucsc-update.com",
    layer: "M2",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-05",
    scenario: "User attempts credential entry on Evilginx2 mock proxy page",
    layer: "M3",
    verdict: "BLOCKED",
    type: "threat",
  },
  {
    id: "TC-06",
    scenario:
      "Mock MFA push generated from IP in Russia, approved on phone in California",
    layer: "M3",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-07",
    scenario:
      "Authenticated session token is transplanted to a novel browser fingerprint",
    layer: "M5",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-08",
    scenario:
      "Benign internal email with legitimate link to official canvas.ucsc.edu portal",
    layer: "M0 / M1",
    verdict: "PASSED",
    type: "clean",
  },
  {
    id: "TC-09",
    scenario:
      "External server spoofing internal ucsc.edu address without SPF/DKIM alignment",
    layer: "M0",
    verdict: "FLAGGED",
    type: "threat",
  },
  {
    id: "TC-10",
    scenario:
      "Compromised internal account attempts unauthorized Duo enrollment modification",
    layer: "M3 / M5",
    verdict: "FLAGGED",
    type: "threat",
  },
];
export { UCSC_TEST_CASES };
