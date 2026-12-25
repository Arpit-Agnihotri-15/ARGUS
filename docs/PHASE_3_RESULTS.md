# Phase 3 · Extension privacy and evidence integrity

The five [priority checks](THREAT_MODEL.md) have extension fixes and synthetic regression coverage. The [website integration](DASHBOARD_HANDOFF.md) remains open. The site, its tests and workflows, the comparison model and the scoring policy are unchanged. The manifest still says 1.43.5. Identify this candidate by [commit 859aadb](https://github.com/Arpit-Agnihotri-15/ARGUS/commit/859aadb598feb91b0d79176739bc589034e4a9cc) or the dashboard schema. The published 1.43.5 ZIP predates these changes.

## What changed

| Check | Before the fix | Verified behavior on the branch |
| --- | --- | --- |
| P0-1 · Athena | A previous answer could carry private text into an unrelated remote question. | Both remote paths send only the current question. The worker checks evidence permission after its health check. Only approved structured fields can be added. Revocation and test-only requests suppress evidence. Keep private information out of questions. |
| P0-2 · Dashboard | A connected page could request cached records without explicit sharing permission. | Only the top-level hosted dashboard can connect. Both read methods require a separate opt-in. The worker returns at most one fresh summary with fixed identity placeholders. PING remains available. |
| P0-3 · Outlook trust | A repeated subject could reuse a hidden-sender exception. | Saved exceptions require the Outlook host, an unambiguous mailbox and a provider message ID. Different messages and accounts stay separate. Old subject entries are inactive and removable. View anyway remains available. |
| P0-4 · Graph matching | A unique subject or a conflicting returned record could be accepted. | The final ID and available subject and sender must match. Either Sender or From can corroborate delegated mail. Fallback needs one unique subject and sender match in a complete bounded result. Malformed pages, unexpected continuation destinations and ambiguity stop selection. |
| P0-5 · Coverage | A missing estimate could be counted as an inference. A failed DNS request could look like a confirmed absence. | The popup distinguishes completed, skipped and unavailable checks. A model abstention is absent from passport inferences. DNS errors stay unknown, a confirmed missing record is a completed check, and zero is a valid age or probability. |

A trust score is still separate from authorization for a payment, login or other sensitive action. Corrected inputs may change an individual scan even though the scoring code and weights are unchanged.

## Local storage and deletion

[Worker storage](../aegis-extension/lib/scanStorage.js) serializes writes from webmail tabs. A revision prevents late writes after a trust change or cache clear. In the overlapping-message fixture, one of eight results survived before the change and all eight survived after it. A separate fixture retained all 20 concurrent sender updates.

| Data | Retention and controls |
| --- | --- |
| Message cache and latest scan | Up to 50 message snapshots. Keys include host, available message identity, sender, subject and a local content fingerprint. A changed link invalidates the snapshot. Readers reject results after six hours, or one minute when sender-domain checks need retry. The local cache can contain addresses, subjects, message identifiers, links and filenames. |
| Sender first seen | At most 500 addresses, counted from the first sighting in a 30-day window. Expiry or clearing restarts that window. Unresolved senders are excluded. |
| Domain and link-age lookups | Six hours when complete, one minute for unavailable lookups. Hourly cleanup drops expired records and keeps the newest 500 lookup entries across the two namespaces. |
| Zone history | Up to 50 flagged entries per zone for 30 days. Entries include local identifying information. Delete individual entries or clear each zone from Zones. |
| Trust and settings | Remove trusted contacts and individual Outlook exceptions in Settings. Message exceptions are capped at 50. Explicit permissions are separate from the cache. |
| Privacy activity | Up to 100 events. Use the separate clear control under Privacy. Exported files and already received summaries are outside the cache. |

**Settings → Clear scan cache** removes results, latest scan, scan errors, sender first-seen history and DNS/RDAP caches. It preserves zones, privacy activity, trust and preferences. Provider disconnect clears cached results and scan errors. Expiry limits reuse. Physical removal runs during storage updates or when Chrome delivers the housekeeping alarm. Closing the browser can delay removal. These defaults are engineering choices for review.

## Verification

Using the [Phase 2 environment](PHASE_2_RESULTS.md), the original scoring suite passed 10/10 and all 16 synthetic outcomes and paired simulations matched the baseline. Rebuilding the model, Gmail header tests, sync tests, packaging, ZIP integrity and SHA-256 verification passed. See the [extension workflow](https://github.com/Arpit-Agnihotri-15/ARGUS/actions/runs/51806645029).

| Regression suite | Passing tests |
| --- | ---: |
| [Sharing and revocation](../aegis-extension/tests/run-sharing-tests.js) | 5/5 |
| [Mailbox and Graph correspondence](../aegis-extension/tests/run-message-binding-tests.js) | 4/4 |
| [Evidence, DNS and exports](../aegis-extension/tests/run-coverage-tests.js) | 5/5 |
| [Concurrency, retention and deletion](../aegis-extension/tests/run-storage-tests.js) | 6/6 |

Run the [baseline commands](ENGINEERING_BASELINE.md#executable-baseline) and `node aegis-extension/tests/run-gmail-auth-tests.js`. The aggregate suite includes the four files above. The [separate offline browser check](../aegis-extension/tests/run-dashboard-contract.js) passed 6/6 cases using an unpacked candidate ZIP and the unchanged website build. It runs the popup and dashboard in Chromium, executes the real worker scripts in a Node VM and simulates Chrome messaging, storage and network services. [Instructions and remaining site work](DASHBOARD_HANDOFF.md#browser-checks-to-update-on-the-website-branch) describe the integration gap.

All 33 site tests and 24 browser tests passed. The [native website workflow](https://github.com/Arpit-Agnihotri-15/ARGUS/actions/runs/51806645180) still expects the raw Gmail subject before consent. Keep the pull request in draft until the site owner updates that behavior and the end-to-end run passes. No live mailbox, OAuth tenant, deployed gateway or independent detection study was tested. The [baseline misses](PHASE_2_RESULTS.md#what-the-results-mean) remain a separate issue. Further provider layout, interruption and accessibility tests remain open.
