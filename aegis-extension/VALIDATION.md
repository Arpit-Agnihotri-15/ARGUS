# Validation follow-up for 1.43.5

**Hold for review.** The historical 1.43.4 baseline was released. The follow-up is local. The initial 100-slot study folder belongs to 1.43.4. Use a separate folder for each version.

## Scoring comparison

Run `node tools/paired-scoring.js` in a full checkout. [Paired outcomes](ai/paired-scoring.json) compare the released 1.43.3 and 1.43.4 classifiers and scoring code to the current implementation on the same 77 legitimate and 23 phishing templates. The four metadata conditions are deliberately simulated. There is no real mailbox, URL, attachment or OTP evidence here.

With all three domain lookups unavailable and provider DMARC passing, the warning results were

| Version | False warnings / 77 | Misses / 23 |
| --- | ---: | ---: |
| 1.43.3 | 20 | 2 |
| 1.43.4 | 0 | 16 |
| 1.43.5 candidate | 0 | 7 |

The candidate recovered nine warnings without changing any quarantine decisions. Twelve additional handcrafted benign notifications also stayed below the warning risk level. The templates informed the rule, so these results are diagnostic. Independent mailbox validation is still outstanding.

Other simulations were unchanged from 1.43.4. Normal metadata left 16 misses. During the outage with no provider result, 20 legitimate templates warned and two phishing templates were missed. Forcing provider failure on every template warned on all 100. These artificial metadata combinations cannot establish deployment accuracy.

## Compare two locked runs

Prepare each directory using the matching extension version's study tool. Copy the unchanged baseline labels.json into the second initialized folder before locking and use exactly the same messages and providers. Keep the two export sets separate. Both sets must include the scan IDs and provider fields introduced in 1.43.4. A blind reviewer must confirm the ID-to-message mapping. The tool checks matching plans, not message content.

    node tools/mailbox-study.js compare CANDIDATE_DIR 1.43.4 BASELINE_DIR

Each threshold reports introduced, resolved and persistent errors. A new export of the same case cannot replace an independent observation. Wilson 95% intervals assume independent cases. Repeated templates, selected samples and imbalanced classes limit interpretation. Zero false quarantines in 50 legitimate trials still gives a 7.13% upper limit. At least 381 independent legitimate trials with zero errors are needed to bring that particular two-sided upper bound below 1%.

## Current status

This is a local candidate. New feature development is paused. The acceptance criteria below are engineering proposals, not measured production guarantees.

| Checkpoint | State | Evidence or next decision |
| --- | --- | --- |
| 1. Reconcile metrics | Passed | The [external report](ai/INDEPENDENT_EVALUATION.md) and JSON are generated and checked together. Historical holdout and CV claims were removed. |
| 2. Repair vocabulary | Passed for artifact | A pinned rebuild retains 12,194 terms. No changes to external confusion counts at the three thresholds. See [model card](ai/MODEL_CARD.md). |
| 3. Correct scoring defects | Passed on fixtures | Provider DMARC pass plus DNS outage no longer counts as an unverifiable sender. Missing lookups no longer trigger an independent category bonus. Duplicate flags on a single attachment count as one file. Unsupported language inputs abstain. |
| 4. Test integration | Passed on fixtures | Chromium loads the actual extension and local website. Controlled storage records test scoring, popup export and the dashboard bridge. Provider sign-in, extraction and real network timing remain unverified. |
| 5. Mailbox study | Awaiting cases | Complete the controlled pilot below. Report failed extractions and missing exports. |
| 6. Training and calibration | Tool tested, dataset pending | Separate training data and a blind holdout are needed. Preserve unseen cases for final evaluation. |
| 7. Release decision | Open | Repeat the study on unseen approved messages. Compare a baseline and candidate on the same cases. Publish rates with counts, intervals, coverage and failure analysis before making accuracy claims. |

## Repeat the review

From aegis-extension in a full checkout run:

    node tools/rebuild-model.js
    node tests/run-tests.js

The tests check the generated evaluation, AI thresholds, missing evidence, provider parity, action assurance, privacy, PDF reports, forensic logic and synthetic decisions. The 16 synthetic messages have 8 legitimate and 8 phishing labels. Quarantine caught the 8 labeled phishing cases. Two legitimate cases triggered warnings. Treat warning burden and quarantine accuracy separately.

From aegis-site after installing the locked dependencies and Playwright Chromium run:

    npm run check
    npm run e2e
    node tests/extension-smoke.mjs

The smoke test accepts an optional unpacked extension directory. It intercepts website requests with local files in a temporary profile and uses synthetic provider results. Score changes should trigger review of the same fixed cases, new failures and the untouched holdout.

## Offline pilot

Use only consented, pre-labeled messages from a controlled study. Keep private exports outside Git and shared folders. The extension JSON can contain personal metadata. No live malicious links, executable samples, credentials or production mailbox access are needed.

From aegis-extension in PowerShell:

    $study = Join-Path $env:LOCALAPPDATA "AEGIS-Study-1.43.5"
    node tools/mailbox-study.js init $study

This creates 100 empty slots, 25 per label per provider. No observations are generated. A coordinator should link each random ID to a distinct pre-labeled case in a separate private register. Edit labels.json before locking. Record browser, provider, language, scenario, expected decision, label source and independent reviewer. Keep repeated templates and threads together. Separate controlled dummy runs from observational mail. Do not use the extension prediction to choose a label.

    node tools/mailbox-study.js lock $study

Give the scanner queue.csv and access to the corresponding approved cases without the answer key. The fingerprint detects accidental edits, not deliberate tampering. For each case open the message, wait for the final scan and export JSON from the extension popup. Save as exports/<id>.json. Dashboard JSON has a different schema. Keep failed cases in the queue. A repeat export of the same scan is rejected. A rescan gets a new ID, so the coordinator must still check that cases are distinct.

    node tools/mailbox-study.js report $study

Exit 2 means incomplete, 1 indicates invalid input. Missing IDs are excluded from scored denominators but remain listed. Partial results are included and identified. A complete run means every planned export is present. It does not establish label quality. Null rates indicate missing denominators. P95 covers recorded worker duration only. The tool reads local reports and emits counts, rates, anonymous IDs and timings.

Review false warnings separately from false quarantines. Investigate every missed phishing case and every legitimate quarantine. Revisit sender verification, missing data, OTP handling and overlapping signals. Check Gmail and Outlook separately across ordinary notifications, financial correspondence, newsletters, regional languages and mixed-language mail. Test failures and offline operation. Record unexpected extraction changes separately from scoring errors.

## Training and deployment evidence

Run Python with scikit-learn 1.9.1, NumPy 2.4.4 and SciPy 1.18.1 and Node on PATH. The tool accepts an authorized UTF-8 CSV with columns text,label,group,split. Use legitimate or phishing, a stable template family ID, and train or test. Remove private data first. The model can retain vocabulary from training examples. The original historical training set was unavailable. This tool creates a separate experiment and never replaces the shipped model.

    python tools/train-candidate.py PATH_TO_PRIVATE_CSV NEW_PRIVATE_DIRECTORY

The training tool rejects canonical duplicates and split leakage by group. It fits vocabulary and weights on training rows only, checks the JS holdout scores against Python and reports abstentions separately. Never train on the bundled validation file, study exports or final blind cases. Use separate development data to select thresholds. Preserve dataset provenance, rights and environment versions.

For a larger validation round target at least 500 distinct legitimate and 500 phishing cases, independently reviewed and separated by source, campaign and time. This is a planning target. A balanced study cannot establish real inbox precision without accounting for message prevalence. Before testing, agree on tolerable false warnings, quarantines, misses, incomplete scans and latency. Compare paired decisions and confidence intervals. A reduction in false alarms that hides more phishing requires review. Keep public claims scoped to the measured population.
