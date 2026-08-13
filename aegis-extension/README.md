# A.E.G.I.S.

**Anti-Phishing Email Gateway & Intelligence System**

A.E.G.I.S. is a privacy-first browser extension that adds explainable phishing-risk analysis directly inside Gmail and Outlook Web. It evaluates sender-domain posture, domain age, visual impersonation, social-engineering language, links and attachment filenames, then displays a 0–100 trust score and an actionable warning.

## Why it matters

Traditional spam filters are mostly invisible and binary. Users often cannot tell why a message was flagged—or why a dangerous message was allowed through. A.E.G.I.S. keeps the user in control by showing the evidence behind every decision and applying a reversible soft-quarantine overlay to high-risk messages.

## Key features

- Works inside Gmail and Outlook Web
- Explainable trust score with per-signal deductions
- SPF and DMARC **DNS-posture** checks
- Sender-domain age lookup through RDAP
- Typosquat, Unicode-confusable and brand-impersonation detection
- Suspicious URL, redirect-disguise and young-link-domain analysis
- Social-engineering phrase detection
- Risky attachment filename and double-extension detection
- Safe, warning and soft-quarantine outcomes
- On-device content analysis with optional manual-scan consent
- Local trusted-sender list, result cache and flagged-message zones
- Separate counts for links scanned, unique risky links and total risk signals
- Full score calculation from 100 to the final verdict
- Versioned message-result cache that avoids reusing a different subject's analysis
- Partial scanning when an Outlook layout hides the sender address
- Reversible trusted-sender management from Settings
- Full/partial scan coverage and measured scan duration
- Visible scan failures with retry and privacy-redacted diagnostics
- Deletable/clearable Zone history and exportable JSON scan reports

## How it works

```text
Opened email
  → sender and visible content extraction
  → local content, link and attachment checks
  → domain-only DNS/RDAP lookups
  → weighted multi-category trust score
  → safe banner, warning or soft quarantine
```

Email body text is analysed locally and is not uploaded to an A.E.G.I.S. server. Domain names are sent to Cloudflare DNS-over-HTTPS and RDAP services for public-record lookups.

## Install locally

1. Open `chrome://extensions` in a Chromium-based browser.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this project folder.
5. Open Gmail or Outlook Web and open an email.

After changing the code, refresh the extension and hard-refresh the webmail tab.

## Outcomes

| Score | Outcome | Behaviour |
|---:|---|---|
| 85–100 | Safe Inbox | Shows a low-risk result |
| 45–84 | Warning | Warns the user and explains the evidence |
| 0–44 | Soft quarantine | Hides message content until the user chooses to reveal or trust it |

The scoring weights are defined in `lib/trustScore.js` and should remain the single source of truth.

## Testing

Run the deterministic local suite:

```bash
node tests/run-tests.js
```

See [`TESTING.md`](TESTING.md) for interpretation, the real-email evaluation protocol and manual Gmail/Outlook checks. Synthetic benchmark results are development evidence, not a claim of real-world accuracy.

## Security and privacy boundaries

- SPF/DMARC checks confirm whether policies are published in DNS. They do **not** prove that the currently displayed message passed SPF, DKIM or DMARC alignment.
- DKIM and per-message authentication require raw headers through Gmail API or Microsoft Graph integration.
- Attachment analysis examines filenames and extensions, not file contents.
- Soft quarantine changes the page presentation; it does not move mail to a server-side folder.
- Public DNS/RDAP availability and webmail DOM changes can affect results.
- When Outlook hides the sender address, A.E.G.I.S. performs a clearly labelled partial scan without sender-domain checks.
- Trusted contacts skip sender-reputation penalties, but their message content, links and attachment filenames are still checked in case an account is compromised.

These limitations are deliberate and should be stated clearly in demonstrations.

## Project structure

| Path | Purpose |
|---|---|
| `background.js` | Network lookups, caching and score orchestration |
| `content.js` | Gmail/Outlook extraction and in-page UI |
| `lib/trustScore.js` | Explainable scoring engine |
| `lib/linkAnalysis.js` | URL-risk analysis |
| `lib/attachmentAnalysis.js` | Attachment filename analysis |
| `lib/confusables.js` | Typosquat and impersonation detection |
| `popup/` | Dashboard, settings and flagged zones |
| `tests/` | Deterministic unit and synthetic benchmark suite |
| `TESTING.md` | Evaluation protocol and metric interpretation |
| `HACKATHON_GUIDE.md` | Demo sequence, safe claims and judge answers |
| `CHANGELOG.md` | Detailed release and repair history |

## Roadmap

1. Validate on a balanced, consented real-email dataset and publish precision/recall.
2. Add raw-header verification through Gmail API and Microsoft Graph.
3. Replace the partial confusables map with full Unicode UTS #39 coverage.
4. Add server-side labels only through explicit OAuth consent.
5. Continue testing across Gmail and multiple Outlook tenant layouts.

## Hackathon positioning

A.E.G.I.S. is best described as an **explainable, multi-signal phishing intelligence engine**. Its competitive strengths are privacy, transparent decisions, cross-platform webmail integration and intervention at the moment a user is about to act.
