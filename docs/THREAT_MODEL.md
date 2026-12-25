# Mailbox data and trust boundaries

**Scope** — Extension v1.43.5 and the website at [171f8f1](ENGINEERING_BASELINE.md). The review covers the path from a rendered message to a warning, an action decision and a report. It identifies risks from source inspection. Actual disclosure, live provider behavior and deployed gateway settings remain unverified.

Protect mailbox confidentiality, provider tokens, the association between a message and its evidence, and the recipient's ability to make an informed decision. Treat rendered mail, imported headers and external requests as untrusted inputs. A provider can authenticate delivery without validating the sender's business intent.

**Candidate update.** The tables below preserve the original review. See the [Phase 3 results](PHASE_3_RESULTS.md) for corrections, retention and residual risks, and the [dashboard handoff](DASHBOARD_HANDOFF.md) for the new sharing contract.

## Where information travels

| Boundary | Data and current behavior | Required review |
| --- | --- | --- |
| Webmail to extension | The [content script](../aegis-extension/content.js) extracts rendered text, identities, visible links, attachment names and available IDs. | Check stale views, hidden senders and incomplete extractions. Keep raw message content local. |
| Worker to public services | [DNS](../aegis-extension/lib/doh.js) and [RDAP](../aegis-extension/lib/rdap.js) requests disclose queried domains. | Minimize data sent. Distinguish timeouts, service errors and confirmed absence of a record. |
| Worker to optional providers | [Gmail metadata](../aegis-extension/OAUTH_SETUP.md) and [Microsoft Graph](../aegis-extension/MICROSOFT_OAUTH_SETUP.md) use separate authorization paths. | Limit scope, require message correspondence and handle disconnect or revoked access as unavailable. |
| Popup to optional remote AI | [Athena](../aegis-extension/popup/popup.js) can answer locally. Remote requests can include a question, history and a separate evidence field. | Inspect all outgoing fields and both the managed and direct paths. A local answer can itself contain scan data. |
| Extension to website | The [manifest](../aegis-extension/manifest.json) permits the hosted dashboard and local development origins. The [bridge](../aegis-site/src/useBridge.js) requests cached data. | Enforce consent at the worker. Review the exact response schema, development origins and revocation. |
| Storage to exports | The browser retains scan data and overrides. Users can export JSON and PDF. | Test deletion across stores. Treat exported files as sensitive copies outside extension control. |

## Five priority checks before feature expansion

These are **proposed behavioral tests**. The sources below identify the decisions to inspect. No runtime result is claimed. Use mock transports, synthetic records and a disposable profile. Capture field names and assertions only.

| ID and risk | Source observation | Passing behavior on a synthetic fixture |
| --- | --- | --- |
| P0-1 · Athena consent | The [popup](../aegis-extension/popup/popup.js) keeps local and remote turns in a shared history. The [worker](../aegis-extension/background.js) handles explicit evidence separately. | Put a unique marker in a local scan explanation. Ask an unrelated remote question with evidence sharing off and again after revocation. Neither outgoing body contains the marker on either route. Check that an ordinary question still works. |
| P0-2 · Dashboard sharing | The [external handler](../aegis-extension/background.js) can return cached scans, the last scan and activity records. The website's collection switch controls requests. | With sharing off or revoked, neither telemetry method returns private fields. With sharing on, assert an explicit approved field list, including nested fields. Keep connection checks possible without mailbox data. |
| P0-3 · Message isolation | [Trust storage](../aegis-extension/content.js) can rely on subject-derived identity when a sender is unresolved. | Two synthetic messages with the same subject and different provider IDs retain independent trust. A second account never inherits an override. Without a stable identity, no persistent exception is created. |
| P0-4 · Provider correspondence | [Outlook candidate selection](../aegis-extension/lib/outlookHeaderAuth.js) has separate sender and subject checks. | A conflicting known identity, multiple candidates or an incomplete result set leaves authentication unavailable. A unique consistent record still works. Include legitimate delegated sending with distinct Sender and From fields. |
| P0-5 · Evidence availability | The [ledger](../aegis-extension/lib/evidenceChallenge.js) uses sender availability and classifier object presence as proxies for some results. The worker also constructs coverage. | Exercise successful, skipped, failed and unavailable checks plus classifier abstention. The UI and exports agree on the reason for each gap. No absent inference is counted as evidence. The challenge leaves the score unchanged. |

## Residual risks and review triggers

Check cache expiry, concurrent writes, sender history retention and deletion after these five checks. Review [the site gateway](../aegis-site/api/athena.js) and [the extension gateway](../aegis-extension/athena-gateway/api/athena.js) separately until the deployed path and controls are established. Revisit this model whenever data destinations, permissions, trust keys or persistence change. Use [private reporting](../SECURITY.md) for new sensitive findings.
