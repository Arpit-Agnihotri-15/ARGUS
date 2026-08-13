# Testing A.E.G.I.S.

Run the deterministic local suite with Node.js:

```bash
node tests/run-tests.js
```

The suite contains focused scoring and link-accounting checks plus a small labeled **synthetic** benchmark. It makes no network requests and executes the same core functions used by the extension.

## Important interpretation

Synthetic results prove that the scoring rules behave as designed; they do **not** establish real-world phishing-detection accuracy. Do not present these figures to judges as production accuracy.

For competition evidence, build a separate, consented dataset containing at least 50 legitimate and 50 phishing samples. Record the expected label before scanning, run each sample, and report the confusion matrix:

- Precision = TP / (TP + FP)
- Recall = TP / (TP + FN)
- Accuracy = (TP + TN) / all samples
- False-positive rate = FP / (FP + TN)

Also measure end-to-end scan time in Gmail and Outlook. Local scoring is normally tiny; DNS and RDAP lookups dominate real latency.

## Manual browser checks

1. Load the project folder as an unpacked extension.
2. Open one established legitimate email, one marketing email, one OTP, one safe email with attachments, and controlled phishing simulations.
3. Confirm the banner appears only inside an open message and does not cover the inbox list.
4. Confirm the popup displays each risk factor and its score deduction.
5. Repeat in Gmail and every Outlook tenant available to the team.
6. Clear the scan cache before retesting a corrected scenario.
