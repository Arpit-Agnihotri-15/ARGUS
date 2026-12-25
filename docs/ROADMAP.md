# A.E.G.I.S. engineering roadmap

[Phase 2](PHASE_2_RESULTS.md) reproduced the regression baseline. The [Phase 3 extension changes](PHASE_3_RESULTS.md) cover the five priority issues plus the cache and DNS checks that affect them. [Website integration](DASHBOARD_HANDOFF.md) is still pending. Provider layout validation and the wider reliability work remain open. The phase numbers are independent of the product roadmap in PRD v2.0 and the extension's historical release gates.

| Phase | Work | Evidence needed to finish |
| --- | --- | --- |
| 0 · Inspect | Record the implementation and known gaps. | Static review completed at `7640c32`. The [baseline](ENGINEERING_BASELINE.md) accounts for later website changes. |
| 1 · Document | Define [working conventions](../AGENTS.md), [data flow](ARCHITECTURE.md), [private reporting](../SECURITY.md) and priority checks. | Review the six documentation files together. Confirm the diff contains no runtime changes or private materials. |
| 2 · Reproduce | Run the extension, model, packaging, dashboard and browser checks before fixes. | A report identifies the exact revision, commands, results and any blocked checks. Preserve failures and agree on how to handle them before comparisons. |
| 3 · Correct privacy and identity issues | Address [P0-1 through P0-5](THREAT_MODEL.md), starting with outbound data sharing. | For each confirmed issue, capture a failing fixture, the corrected result and a positive control. Document any finding that cannot be reproduced. Keep model and score rules fixed. |
| 4 · Improve reliability | Check retention, deletion, simultaneous scans, DNS errors, stale caches and provider layout changes. | Verify consistent UI and export behavior under interrupted lookups, repeated subjects and account changes. Test the packaged extension against the site. |
| 5 · Complete evidence guidance | Connect header evidence, record verification activity and preserve provenance across exports. | A reviewer can trace a decision and see missing evidence. Resolving a challenge never grants authorization or silently changes the score. |
| 6 · Validate independently | Evaluate detection and action guidance as separate questions. | Publish denominators, false warnings, false quarantines, misses, abstentions, incomplete scans, latency and uncertainty. Separate language-only results from complete system results. |
| 7 · Decide on release | Review privacy, provider support, accessibility, rollback and known limitations. | Record the tested build, artifact checks, unresolved risks and release decision. A published ZIP alone does not establish readiness. |

## Where does IP location fit?

The PRD calls origin tracing product Phase 3. Engineering Phase 3 here covers privacy, identity and evidence quality. The current [relay parser](../aegis-extension/lib/relayPath.js) works offline. This branch adds no IP geolocation, ASN lookup, map or campaign clustering. Those features need separate planning for evidence provenance, disclosure and confidence. A relay address alone cannot identify a person's location.

## Reconcile earlier product requirements

| PRD v2.0 reference | Current interpretation and next decision |
| --- | --- |
| FR-1.4 · Training | Preserve the [current classifier](../aegis-extension/ai/MODEL_CARD.md) as a comparison point. Train any candidate separately with documented rights, grouped splits, reproducible preprocessing and Python to JavaScript parity checks. |
| FR-2.2–2.3, FR-3, FR-4 · Forensics | The offline [relay parser](../aegis-extension/lib/relayPath.js) is a starting point. Expose source and confidence before considering network enrichment or campaign grouping. Separate claims about infrastructure from claims about people. |
| FR-5.3–5.4 · Reports | Website code now lives in this repository. Check export compatibility field by field. A digest of a dashboard snapshot cannot establish a chain of custody. |
| FR-6.1–6.4 · Privacy and challenge resolution | Verify consent across every outbound path. Define retention and masking. A proposed resolution record should identify the action, source, verification channel, reviewer, time, outcome and remaining limitations. Minimize identifiers and specify deletion behavior before storing it. |

## Independent study

Plan the study while stabilizing the implementation. Follow [VALIDATION.md](../aegis-extension/VALIDATION.md) for the controlled pilot. The proposed 100 slots cover 25 legitimate and 25 phishing cases per provider across Gmail and Outlook. Empty slots count as missing observations. Agree on acceptable errors and latency before viewing results. Keep labels independent of predictions and related templates together. Use only explicitly authorized cases and keep exports outside Git.

For the Evidence Challenge System, separately compare ordinary warnings with action-specific guidance on synthetic scenarios. Measure correct decisions, unnecessary interruptions and confidence when relevant evidence is missing. A change in classifier performance cannot answer whether the guidance helps users.
