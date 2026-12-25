# A.E.G.I.S.

**Anti-Phishing Email Gateway & Intelligence System**

A.E.G.I.S. is a privacy-first browser extension that adds explainable phishing-risk analysis directly inside Gmail and Outlook Web. It evaluates sender-domain posture, domain age, visual impersonation, social-engineering language, links and attachment filenames, then displays a 0–100 trust score and an actionable warning.

The 1.43.5 validation candidate continues the Phase 2 Evidence Challenge Alpha while preserving the v0.41 Phase 1 scoring engine. It adds an Outlook compose/draft guard, keeps Microsoft Graph sender/from/recipient identities distinct, and makes Athena's responses easier to scan. The deterministic evidence-provenance ledger remains unchanged: evidence is labelled Observed, Provider-reported, Inferred, Untrusted or Unavailable, and the engine does not alter the trust score or claim that a person authorized an action.

**Review branch** · [Phase 2 baseline](../docs/PHASE_2_RESULTS.md) · [Phase 3 changes, tests and storage limits](../docs/PHASE_3_RESULTS.md) · [Website handoff](../docs/DASHBOARD_HANDOFF.md)

[Open the hosted web dashboard](https://argus-theta-three.vercel.app/)

**Dashboard sharing defaults to off.** In the extension, use Settings → Share latest scan summary to allow the hosted dashboard to read a limited summary. Turning it off stops subsequent reads. Close or clear an already open dashboard to discard summaries it received. See the [website integration notes](../docs/DASHBOARD_HANDOFF.md) before updating the bridge or its browser tests.

## Why it matters

Traditional spam filters are mostly invisible and binary. Users often cannot tell why a message was flagged—or why a dangerous message was allowed through. A.E.G.I.S. keeps the user in control by showing the evidence behind every decision and applying a reversible soft-quarantine overlay to high-risk messages.

## Key features

- Works inside Gmail and Outlook Web
- One-click access to the A.E.G.I.S. web dashboard
- Explainable trust score with per-signal deductions
- SPF and DMARC **DNS-posture** checks
- Optional Gmail and Outlook Verified Header Modes for provider-reported per-message SPF, DKIM and DMARC results
- Metadata-limited OAuth permissions (`gmail.metadata` / `Mail.ReadBasic`); Standard Mode remains available without login
- Outlook provider sender/Reply-To recovery for layouts that otherwise produce a Partial scan
- PKCE-protected Microsoft sign-in with session-only access tokens and no refresh-token scope
- Sender-domain age lookup through RDAP
- Display-name/actual-address and visible Reply-To mismatch detection
- Full Unicode UTS #39 v17.0.0 confusable mapping with character-level evidence
- Typosquat and brand-impersonation detection
- Suspicious URL, redirect-disguise and young-link-domain analysis
- Protected Link Click Guard with actual destination, reasons and Cancel/Continue controls
- Social-engineering phrase detection
- Trained local phishing-language classifier (TF-IDF + Logistic Regression) with explainable feature evidence
- Conservative AI fusion: the model cannot quarantine an email by itself and OTP deductions are suppressed
- Risky attachment filename and double-extension detection
- Safe, warning and soft-quarantine outcomes
- On-device content analysis with optional manual-scan consent
- Local trusted-sender list, result cache and flagged-message zones
- Separate counts for links scanned, unique risky links and total risk signals
- Full score calculation from 100 to the final verdict
- Versioned message-result cache that avoids reusing a different subject's analysis
- Partial scanning when an Outlook layout hides the sender address
- Reversible trusted-sender management from Settings
- Immediate Outlook trust refresh: stale quarantine scores are invalidated and rescanned
- Honest message-specific trust when Outlook hides the sender address
- Matching score colors and verdict thresholds across the header and popup
- Direct rendering of fresh popup rescans, avoiding stale Outlook results
- Privacy Activity Log for A.E.G.I.S.-initiated local scans and domain-only DNS/RDAP lookups
- Full/partial scan coverage and measured scan duration
- Visible scan failures with retry and privacy-redacted diagnostics
- Deletable/clearable Zone history and exportable JSON scan reports
- Independently evaluated packaged classifier with pinned model hash and release checks
- Floating Home-tab Athena assistant with local explanations, a saved-once Gemini-key fallback, managed-gateway readiness, explicit evidence consent, single-question remote requests, a 20-second timeout and privacy logging
- Offline raw-EML header parser that stops at the body boundary and never retains message-body content
- Relay reconstruction with explicit caller-attested boundaries, unverified-header labels, timestamp anomaly reporting and no human-attribution claim
- Phase 2 Evidence Challenge Engine with per-item provenance labels and explicit missing-evidence states
- Deterministic, action-specific verification challenges for payment, credential, data-sharing, link and attachment requests
- Evidence Challenge export inside the existing local Evidence Passport; raw body, raw headers and full URLs remain excluded

## How it works

```text
Opened email
  → sender and visible content extraction
  → local display-name / visible Reply-To consistency check
  → local Unicode UTS #39 lookalike normalization
  → local trained ML language estimate plus content, link and attachment checks
  → domain-only DNS/RDAP lookups
  → optional Gmail/Outlook provider-header results (only after OAuth consent)
  → weighted multi-category trust score
  → safe banner, warning or soft quarantine
  → protected-click warning before a risky link opens
```

Email body text is analysed locally and is not uploaded to an A.E.G.I.S. server. Domain names are sent to Cloudflare DNS-over-HTTPS and RDAP services for public-record lookups. If the user explicitly connects a provider, selected metadata is requested directly from the Gmail API or Microsoft Graph; the body is outside the requested scope.

Athena's common score and security explanations remain local. General questions use either a user-supplied Gemini key saved in the browser profile or, after a separately authenticated and rate-limited service is deployed, the managed A.E.G.I.S. gateway. Sanitized scan evidence is shared only when the user enables the separate consent toggle. The worker sends the current question without prior turns. Evidence sharing adds only a score, outcome, coverage mode, fixed risk categories and action decisions. Never put private mail in a general question or a provider key in source.

See [the validation plan](VALIDATION.md) for progress, release criteria and the offline mailbox study.

## Local AI model

The [model card](ai/MODEL_CARD.md) documents the inherited weights, preprocessing and limitations. Use the [generated external evaluation](ai/INDEPENDENT_EVALUATION.md) for language metrics. The complete extension has no established real-mail accuracy figure. Trust scores are rule-based. The complete test suite includes regression checks for model drift and decision boundaries.

## Install locally

1. Open `chrome://extensions` in a Chromium-based browser.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this project folder.
5. Open Gmail or Outlook Web and open an email.

After changing the code, refresh the extension and hard-refresh the webmail tab.

Standard Mode works immediately. For optional provider-header results, follow [`OAUTH_SETUP.md`](OAUTH_SETUP.md) for Gmail and [`MICROSOFT_OAUTH_SETUP.md`](MICROSOFT_OAUTH_SETUP.md) for Outlook. Never add a client secret.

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

- Standard Mode SPF/DMARC checks confirm whether policies are published in DNS. They do **not** prove that the currently displayed message passed authentication.
- Optional Gmail Verified Header Mode reads selected metadata headers and shows Gmail's delivery-time SPF/DKIM/DMARC results. It does not read the message body, retain the original header, or independently repeat DKIM cryptography.
- Optional Outlook Verified Header Mode uses Microsoft Graph `Mail.ReadBasic` for the open message's Sender, From, To/Cc, Reply-To and selected delivery headers. When Outlook's URL contains an incompatible Exchange ID, A.E.G.I.S. first uses a 10-result subject search. If personal Outlook's RequestBroker rejects that request, it inspects at most 100 recent basic-metadata records, exact-checks subject/sender locally and continues only for one unambiguous message. Organization-controlled accounts may require administrator approval; A.E.G.I.S. never bypasses that policy. It does not request the body, preview, attachments, full `Mail.Read`, `offline_access` or a refresh token.
- The extension popup exports JSON and a locally generated PDF. The site's limited dashboard summary omits identifying data and cannot replace the local evidence report.
- Outlook OAuth uses a public client with PKCE. Its access token is kept only in extension-session storage/memory and cleared on disconnect; it is never exported in a report.
- Standard Mode checks Reply-To only when the webmail reading pane exposes it. Outlook Verified Header Mode can replace this with provider metadata; Gmail mode currently requests authentication-result headers only.
- Attachment analysis examines filenames and extensions, not file contents.
- Soft quarantine changes the page presentation; it does not move mail to a server-side folder.
- Public DNS/RDAP availability and webmail DOM changes can affect results.
- When Outlook hides the sender address, A.E.G.I.S. performs a clearly labelled partial scan without sender-domain checks.
- In partial mode, **Trust this message** requires both an Outlook message ID and an unambiguous mailbox address in the account control. If either is missing, use **View anyway** once. Legacy subject-based overrides remain removable and no longer grant trust. A subject alone cannot resolve a Graph lookup. The final record must agree with the requested ID and available subject and sender, allowing delegated Sender and From identities.
- Settings lists these overrides separately under **Trusted Outlook messages**, where each can be removed.
- Trusted contacts skip sender-reputation penalties, but their message content, links and attachment filenames are still checked in case an account is compromised.
- Protected Click is an additional browser warning, not an absolute block; the user can deliberately continue after reviewing the evidence.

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
| `lib/uts39-data.js` | Packaged official Unicode UTS #39 confusable mappings |
| `lib/senderIdentity.js` | Display-name, shown-address and visible Reply-To consistency checks |
| `lib/sharing.js` | Approved dashboard and Athena fields |
| `lib/scanCache.js` and `lib/scanStorage.js` | Cache freshness, queued storage writes and cleanup |
| `lib/privacyLog.js` | Privacy-safe activity-event allow-list and retention cap |
| `lib/gmailHeaderAuth.js` | Trusted Gmail Authentication-Results parsing and input validation |
| `popup/` | Dashboard, settings and flagged zones |
| `tests/` | Deterministic unit and synthetic benchmark suite |
| `TESTING.md` | Evaluation protocol and metric interpretation |
| `HACKATHON_GUIDE.md` | Demo sequence, safe claims and judge answers |
| `OAUTH_SETUP.md` | One-time metadata-only Google OAuth configuration |
| `MICROSOFT_OAUTH_SETUP.md` | One-time Outlook `Mail.ReadBasic` + PKCE configuration |
| `CHANGELOG.md` | Detailed release and repair history |

## Roadmap

1. Validate Phase 1 on a balanced, consented real-email dataset and publish end-to-end precision/recall.
2. Integrate the existing raw-EML/relay evidence into the user-visible Phase 2 confidence ledger without retaining message bodies.
3. Add a user-driven challenge-resolution record with explicit source, timestamp and non-authorization limitations.
4. Evaluate whether generated challenges improve user decisions without increasing unsafe confidence.
5. Continue testing across Gmail and multiple Outlook tenant layouts.

## Hackathon positioning

A.E.G.I.S. is best described as an **explainable, multi-signal phishing intelligence engine**. Its competitive strengths are privacy, transparent decisions, cross-platform webmail integration and intervention at the moment a user is about to act.
