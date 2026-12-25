# How a scan becomes a decision

This describes the source at [171f8f1](https://github.com/Arpit-Agnihotri-15/ARGUS/tree/171f8f1fd6fe6c10052103857c4c7fbd16a8fcbd). The [baseline](ENGINEERING_BASELINE.md) separates repository observations from runtime evidence.

For the review branch, the [storage worker](../aegis-extension/lib/scanStorage.js) serializes local scan writes and the [outbound serializer](../aegis-extension/lib/sharing.js) limits optional sharing. See [Phase 3](PHASE_3_RESULTS.md) and the [dashboard contract](DASHBOARD_HANDOFF.md) for differences from the snapshot.

## One message, three questions

Consider a synthetic email asking a recipient to change payment details. The mail provider reports a DMARC pass. That describes the provider's assessment of the message. The extension can still advise independent verification of the payment instruction. A challenge explains what remains unresolved. It cannot approve the change.

| Question | Producer | Output and interpretation |
| --- | --- | --- |
| What technical risk did we find? | [Trust scoring](../aegis-extension/lib/trustScore.js) | Scores 85–100 yield `SAFE_INBOX`, 45–84 yield `WARNING_BANNER`, and 0–44 yield `QUARANTINE`. These are UI decisions. The score is not a probability. |
| What does the recipient need to verify? | [Proof-of-Action](../aegis-extension/lib/actionAssurance.js) | Version 1.0 evaluates requirements per action. The summary takes the most restrictive decision in order of `BLOCKED`, `UNKNOWN`, `VERIFY_FIRST`, then `ALLOWED`. Technical coverage excludes requirements marked `REQUIRED`. |
| What evidence supports the guidance? | [Evidence Challenge](../aegis-extension/lib/evidenceChallenge.js) | The alpha ledger records provenance and unmet requirements. Overall status is `DO_NOT_PROCEED`, `CHALLENGE_REQUIRED` or `NO_CHALLENGE`. It preserves the trust score. |

## Runtime path

1. The [Manifest V3 extension](../aegis-extension/manifest.json) loads [content.js](../aegis-extension/content.js) in supported Gmail and Outlook Web pages. The script reads rendered fields, checks cache and trust state, and can present a provisional result. An inbox row may expose less information than an open message.
2. The [service worker](../aegis-extension/background.js) handles `SCORE_SENDER`. It combines local identity, language, link and filename signals with domain checks and available provider metadata. [DNS](../aegis-extension/lib/doh.js) describes policy publication. [Gmail](../aegis-extension/lib/gmailHeaderAuth.js) and [Outlook](../aegis-extension/lib/outlookHeaderAuth.js) parse provider results. The extension does not independently verify DKIM signatures.
3. The worker attaches coverage, assesses actions and builds the ledger. The content script displays guidance and caches results. Soft quarantine hides rendered content in the page. Protected Click can warn before navigation. Attachment analysis inspects filenames only.
4. The [popup](../aegis-extension/popup/popup.js) presents scan results and produces exports. Athena handles local questions separately from optional general AI requests. The [website bridge](../aegis-site/src/useBridge.js) requests telemetry when connected and collecting. [Dashboard normalization](../aegis-site/src/evidence.ts) transforms records for review.
5. Raw EML analysis uses a separate worker handler and [header evidence builder](../aegis-extension/lib/headerEvidence.js). Relay trust depends on the supplied boundary. A parsed header alone cannot establish the sender's location or identity.

## Fields to preserve across consumers

| Field or object | Contract at this revision | Review concern |
| --- | --- | --- |
| `scanId`, `mailProvider`, `scanDurationMs` | The worker generates a fresh scan ID, provider label and timing. | A rescan creates a new scan ID. A persistent message override needs a stable message identity. |
| `scanCoverage`, `messageAuthentication` | Coverage has completed and unavailable lists and may include skipped checks. Authentication has its own availability. | Distinguish an unavailable lookup, a skipped check and a completed negative result. |
| `actionAssurance` | Version 1.0 includes actions, requirements, coverage and summary decision. | Keep high-impact verification steps visible even at full technical coverage. |
| `evidenceChallenge` | `aegis.evidence-challenge` 1.0-alpha contains a ledger, summary, challenges and limitations. | Preserve observed, provider-reported, inferred, untrusted and unavailable states. A declared state may have no producer yet. |
| `evidencePassport` | Popup JSON uses `aegis.evidence-passport` 1.0 and groups facts, inferences, gaps and limits. | The dashboard has its own representation. Do not assume a lossless round trip or use the snapshot digest as proof of original authorship. |

These are descriptions of current fields. A shared formal schema, persisted challenge resolution and a completed Evidence Challenge Protocol remain proposed. See the [data boundaries](THREAT_MODEL.md) before extending any consumer.
