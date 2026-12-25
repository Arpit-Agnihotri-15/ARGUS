# Engineering baseline · 25 December 2026

This snapshot used [171f8f1](https://github.com/Arpit-Agnihotri-15/ARGUS/commit/171f8f1fd6fe6c10052103857c4c7fbd16a8fcbd) as its source reference. See the [Phase 2 results](PHASE_2_RESULTS.md) for the executable baseline and the [Phase 3 report](PHASE_3_RESULTS.md) for the candidate.

## Which revision is under review?

| Reference | What it establishes |
| --- | --- |
| [Phase 0 to main](https://github.com/Arpit-Agnihotri-15/ARGUS/compare/7640c32...171f8f1) | Phase 0 inspected `7640c32`. The seven additional commits through PR #19 changed only `aegis-site/`. Repeat website checks at the newer revision. |
| [Published v1.43.5](https://github.com/Arpit-Agnihotri-15/ARGUS/releases/tag/v1.43.5) | GitHub lists `AEGIS.zip` and its checksum at release target `788f712`. The extension subtree at the tag and at `171f8f1` has the same Git tree ID, `829b49f827eff1c00cb93854e4529c461667499e`. No archive contents or deployment were verified here. |
| [Manifest](../aegis-extension/manifest.json) and [site package](../aegis-site/package.json) | Extension 1.43.5 and site package 1.0.0 have independent version numbers. Website changes do not imply a new extension release. |
| [Changelog](../aegis-extension/CHANGELOG.md) and [validation notes](../aegis-extension/VALIDATION.md) | Both retain pre-publication language for 1.43.5. The release exists. Independent mailbox validation is still outstanding. |

## Evidence and limits

- **Present in source.** The [scan pipeline](ARCHITECTURE.md) includes local inference, deterministic scoring, provider adapters, Proof-of-Action, an alpha evidence ledger and popup exports. Browser sign-in, live extraction, organizational compatibility and actual deployment settings remain unverified.
- **Priority review.** [Five priority checks](THREAT_MODEL.md) cover AI consent, dashboard data sharing, message trust isolation, provider matching and evidence availability. Static review alone cannot establish how often these occur. The priority reflects the impact of a wrong decision or unintended disclosure.
- **Model baseline.** The [model card](../aegis-extension/ai/MODEL_CARD.md) supersedes the earlier 20,000-feature description. The current artifact retains 12,000 base and 194 supplementary features. Compare its digest with the [integrity manifest](../aegis-extension/ai/model_integrity.json). Rebuilding preserved weights does not reproduce the original training process.
- **Evaluation scope.** The [language evaluation](../aegis-extension/ai/INDEPENDENT_EVALUATION.md) reports 2,000 rows but only 100 distinct normalized texts, including 23 phishing and 77 legitimate texts. The corpus informed development. It cannot serve as an independent blind test of the extension.

### Recorded outcomes reproduced in Phase 2

| Source | Recorded outcome | What to compare |
| --- | --- | --- |
| [Synthetic runner](../aegis-extension/tests/run-tests.js) and [validation notes](../aegis-extension/VALIDATION.md) | 8 of 8 phishing fixtures quarantined. 2 of 8 legitimate fixtures warned. | Count quarantine and warning burden separately. |
| [Paired scoring](../aegis-extension/ai/paired-scoring.json) under normal simulated metadata | 16 of 23 phishing templates missed. | Keep the same templates and simulated conditions. |
| Same comparison with all three domain checks unavailable and provider DMARC passing | Version 1.43.5 missed 7 of 23 phishing templates and warned on 0 of 77 legitimate templates. | Never pool metadata scenarios or infer live detection rates from a simulated outage. |

## Executable baseline

Run before functional changes, in an isolated full clone at the recorded revision with Node.js 24. Use a disposable browser profile, synthetic data and no production credentials. The reconstruction and comparison tools read historical Git objects. If the objects are missing, obtain the full history before interpreting a failure. Keep the model, rules, fixtures and generated results unchanged. Omit all regeneration flags.

From the repository root, record the environment and run each command separately. Stop and record an unexpected failure before diagnosing it.

```sh
git status --short --branch
git rev-parse HEAD
node --version
npm --version
node aegis-extension/tools/rebuild-model.js
node aegis-extension/tools/paired-scoring.js
node aegis-extension/tests/run-tests.js
node scripts/test-sync.mjs
node scripts/package.mjs
```

The [packager](../scripts/package.mjs) reads committed HEAD. Check ZIP integrity and the checksum as in the [extension workflow](../.github/workflows/extension-release.yml). Run the following in `aegis-site/` with locked dependencies and local test services. The [website workflow](../.github/workflows/website.yml) also installs Chromium system dependencies on its Linux runner.

```sh
npm ci
npm run check
npx playwright install chromium
npm run e2e
node tests/extension-smoke.mjs
```

Record each command's revision, OS, runtime and browser versions, exit code, counts, duration, skipped checks and sanitized failure summary. Save the report separately from this snapshot. Compare final Git status with the initial status. A missing dependency is a blocked check. A passing smoke test covers the synthetic bridge only. Publication and website verification are separate workflows.
