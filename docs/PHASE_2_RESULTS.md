# Phase 2 · Regression baseline

On 25 December 2026 we checked [0371e86](https://github.com/Arpit-Agnihotri-15/ARGUS/commit/0371e861b3972b2626a8b86d571dd892246903d7) before making extension changes. The working tree was clean before and after the run. The environment used Linux, Node.js 24.24.0, npm 11.21.3 and Git 2.56.1 with full Git history. No live mailboxes or personal credentials were used.

## Local results

| Command from the [baseline procedure](ENGINEERING_BASELINE.md#executable-baseline) | Result |
| --- | --- |
| `node aegis-extension/tools/rebuild-model.js` | Passed. The 12,194-term artifact and integrity manifest matched without regeneration. |
| `node aegis-extension/tools/paired-scoring.js` | Passed. The checked-in paired results matched across four simulated metadata conditions and two thresholds. |
| `node aegis-extension/tests/run-tests.js` | Passed, including 10/10 scoring unit tests, the 16 synthetic cases, provider, reporting, evidence and release checks. |
| `node scripts/test-sync.mjs` | Passed using disposable repositories. |
| `node scripts/package.mjs` | Packaged committed HEAD as 1.43.5. ZIP integrity and SHA-256 verification both passed. |
| `npm ci --ignore-scripts` and `npm run check` | Passed in a disposable copy of the website. Type checking, lint, 33 tests and the production build completed. |
| `npm run e2e` | 24/24 passed in 1.8 minutes with a temporary Chromium 158.0.8127.0 headless shell and the disposable build. |

The extension and website trees at `0371e86` matched the [original source baseline](ENGINEERING_BASELINE.md) at `171f8f1`. Only documentation changed between the revisions. The standard Playwright CDN returned HTTP 403 locally. A separate Chrome for Testing launch was blocked by the environment's socket restrictions. The [baseline GitHub Actions run](https://github.com/Arpit-Agnihotri-15/ARGUS/actions/runs/51801746737) independently passed the browser suite and extension smoke test at this exact revision. Those checks use synthetic provider data. The website working tree was left untouched.

## What the results mean

The 16 fixtures produced eight quarantines for eight phishing examples, zero false quarantines and two warnings for eight legitimate examples. The separate 100-template comparison below uses simulated metadata. The counts refer to warnings or stronger decisions at the 85 boundary.

| Simulated metadata | Missed phishing out of 23 | Legitimate warnings out of 77 |
| --- | ---: | ---: |
| Normal | 16 | 0 |
| Lookup outage, no provider result | 2 | 20 |
| Lookup outage, provider DMARC pass | 7 | 0 |
| Lookup outage, forced provider failure | 0 | 77 |

The existing suite is reproducible and still misses many cases in the normal simulation. Keep the scoring rules and model fixed for Phase 3. Treat this table as a regression reference only. It cannot estimate real inbox accuracy. Provider sign-in, current webmail layouts, calibration and an independent mailbox study remain open.
