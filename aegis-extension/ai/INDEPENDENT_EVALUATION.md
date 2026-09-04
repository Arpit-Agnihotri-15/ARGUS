# A.E.G.I.S. Independent AI Evaluation

## Purpose

This evaluation tests the already-packaged A.E.G.I.S. TF-IDF + Logistic Regression model on a dataset that was not used for its random train/test split. The model and thresholds were not retrained or adjusted after seeing these results.

## External dataset

- Dataset: **Phishing validation emails dataset**
- Publisher: Zenodo
- DOI: `10.5281/zenodo.13474746`
- Published: 29 August 2024
- Published size: 2,000 labelled messages (1,000 safe and 1,000 phishing)
- Downloaded CSV MD5: `1bf8ec0fe3f67e12dd275ce5b2b91b69`
- Dataset description: a mixture of real-world and artificially generated messages intended for model validation

The dataset contains many short repeated templates with small substitutions such as names, meeting times and prize amounts. Normalized exact-text deduplication reduced 2,000 rows to 100 distinct message templates. Results are therefore reported both before and after deduplication.

## Results on all 2,000 published rows

| Threshold | Accuracy | Phishing precision | Phishing recall | Phishing F1 | False positives | False negatives |
|---:|---:|---:|---:|---:|---:|---:|
| 0.50 — low signal | 79.45% | 74.44% | 89.70% | 81.36% | 308 | 103 |
| 0.75 — suspicious | 68.30% | 72.93% | 58.20% | 64.74% | 216 | 418 |
| 0.95 — high confidence | 64.50% | 100.00% | 29.00% | 44.96% | 0 | 710 |

- ROC-AUC: **0.8769**
- Brier score: **0.1607**

## Results on 100 normalized exact-unique templates

Deduplication changes the class balance to 77 safe templates and 23 phishing templates because phishing templates were repeated more often in the published file.

| Threshold | Accuracy | Phishing precision | Phishing recall | Phishing F1 | False positives | False negatives |
|---:|---:|---:|---:|---:|---:|---:|
| 0.50 — low signal | 69.00% | 42.31% | 95.65% | 58.67% | 30 | 1 |
| 0.75 — suspicious | 76.00% | 48.72% | 82.61% | 61.29% | 20 | 4 |
| 0.95 — high confidence | 91.00% | 100.00% | 60.87% | 75.68% | 0 | 9 |

- ROC-AUC: **0.9407**
- Brier score: **0.2308**

## Interpretation

The external result is materially lower than the 98.23% random holdout result. This confirms the model card's warning that a random split from one historical corpus can overstate real-world generalization.

The model ranks most phishing templates above safe templates reasonably well, as shown by ROC-AUC, but its probabilities are not sufficiently calibrated to serve as a standalone verdict. The 0.50 threshold provides high recall but also many false positives. The 0.95 threshold is highly conservative: it produced no false positives in this validation set, but missed many phishing messages.

This supports the existing A.E.G.I.S. architecture:

- AI remains a supporting linguistic signal.
- AI deductions remain capped.
- OTP messages suppress AI deductions.
- A clean message cannot be quarantined by AI alone.
- Sender identity, authentication, links, domains and attachments remain independent evidence categories.

## Limitations

- Only 100 normalized exact-unique templates exist in the 2,000-row file.
- Messages are short and mostly English.
- The dataset includes artificially generated examples.
- Exact-source overlap cannot be disproved without the original training rows and complete provenance for both corpora.
- These figures are external-dataset evidence, not production accuracy.
- No threshold was selected or modified using this validation result.

## Reproduction

Run the packaged JavaScript model unchanged:

```bash
node tests/run-independent-ai-evaluation.js /path/to/Phishing_validation_emails.csv
```

The machine-readable output is stored in `ai/independent_evaluation_metrics.json`.
