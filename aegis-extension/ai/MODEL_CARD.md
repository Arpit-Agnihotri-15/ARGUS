# A.E.G.I.S. language classifier

The extension runs TF-IDF and logistic regression locally on up to 4,000 normalized characters. Its output is an uncalibrated wording-risk score. Sender identity, authorization and the final inbox decision require other evidence.

## Provenance

The historical model references puyang2025/phish-email-datasets (Phishing_Email.parquet). The original training split, training program and held-out predictions are unavailable in this repository. Previous holdout and cross-validation summaries are unverified and withdrawn from current claims. Git tag v1.43.3 preserves them for audit.

This candidate retains the published intercept, the first 12,000 feature weights and 194 manually weighted additions. It removes generated hexadecimal suffix variants with an existing stem and terms unreachable by the one-to-three-token runtime. The resulting model contains 12,194 terms. This operation reproduces the artifact from a pinned Git revision without training a new model.

## Reproduce

From the extension folder in a full Git checkout run:

    node tools/rebuild-model.js
    node tests/run-independent-ai-evaluation.js

The first command checks the exact artifact and integrity manifest. The second checks the external metrics and generated report. Both fail on drift. Use --write only for a reviewed regeneration. Retain the previous comparison in Git.

See [the evaluation](INDEPENDENT_EVALUATION.md) for the three thresholds. On the bundled sample, pruning changed no aggregate confusion counts. External validation has substantial duplication and cannot establish deployment accuracy. The model may underrepresent current attacks, regional languages and ordinary workplace mail. Scores are not calibrated probabilities. OTP handling suppresses language penalties. Language alone deducts at most 12 points. In 1.43.5 a separate review rule caps otherwise safe scores at 84 when the available language score is between 0.95 and 1 inclusive and both SPF policy and domain age lookups return null. This applies to final scans of unfamiliar, untrusted senders with an address, excluding likely OTPs. It preserves provider authentication results and cannot trigger quarantine. See [validation limitations](../VALIDATION.md).

A replacement requires documented data rights, separated acquisition sources, grouped splits before fitting, frozen preprocessing and thresholds, executable training code and evaluation through the actual JS runtime on unseen data.
