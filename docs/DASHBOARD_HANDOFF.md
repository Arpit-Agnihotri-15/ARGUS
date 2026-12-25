# Website handoff · Dashboard summary v1

**For the teammate maintaining the website:** this extension change affects [useBridge.js](../aegis-site/src/useBridge.js), [evidence.ts](../aegis-site/src/evidence.ts) and [extension-smoke.mjs](../aegis-site/tests/extension-smoke.mjs). No website code or workflow is changed. Coordinate the smoke-test update before merging the combined integration. The old test expects an unapproved subject to appear automatically. That expectation is intentionally incompatible with this privacy boundary.

## What the site should do

1. Keep using `PING` for connectivity. Success tells you the extension is installed. It grants no data access. Only the top-level hosted origin `https://argus-theta-three.vercel.app` can connect. Local development should use mocks. For browser integration tests intercept that exact origin with a local build.
2. On `GET_TELEMETRY` or its alias `GET_SCANS`, handle `{ "ok": false, "code": "SHARING_DISABLED" }` separately from disconnection. Show “Open A.E.G.I.S. → Settings → Share latest scan summary”. Clear previously received records on revocation and stop displaying cached private information. The existing bridge retains records until the user clears or closes it. The site cannot enable sharing.
3. Treat `SHARING_UNAVAILABLE` as a read error. On success consume only `telemetry.lastScan`. A null value means there is no compatible scan yet. Use the random scan ID for deduplication. These are individual scans, not a message history. The extension sends no backlog.
4. Show a limited-summary indicator. Sender and subject are fixed placeholders for the current reader. Do not infer identity, domain health, exact times, complete evidence or safety from omitted fields. Keep demo data separate. Review exports so that hidden details are not presented as actual observations.

## Example response with consent

```json
{
  "ok": true,
  "version": "1.43.5",
  "schema": "aegis.dashboard-summary.v1",
  "telemetry": {
    "lastScan": {
      "scanId": "667149c3-7fe1-4691-8574-62c3211bcb3a",
      "engineVersion": "1.43.5",
      "mailProvider": "gmail",
      "sender": "Private sender",
      "subject": "Scan summary",
      "score": 80,
      "outcome": "WARNING_BANNER",
      "summary": {
        "sender": [{"label": "sender adjustment", "delta": -20}],
        "content": [], "links": [], "attachments": [], "ai": [], "platform": []
      },
      "scanCoverage": {"mode": "partial", "retryDomainChecks": true},
      "stats": {"domainReviewRequired": false},
      "messageAuthentication": {"available": false},
      "actionAssurance": {"summaryDecision": "VERIFY_FIRST"}
    }
  }
}
```

The schema field distinguishes this change from older builds with the same manifest version. Authentication, when available, also carries provider, SPF, DKIM and DMARC statuses. Values outside allowed sets are omitted or null. See [the serializer](../aegis-extension/lib/sharing.js) for the precise fields. Never request raw labels, addresses, subjects, recipient lists, filenames, message IDs, URLs, logs, trust overrides or tokens.

## Browser checks to update on the website branch

- Start with a clean temporary profile. Expect PING to work and summary reads to be denied. Check the sharing instructions.
- With a synthetic scan already stored, open the extension popup, select Settings and check `#dashboardSharingEnabled`. Wait for the setting to save. The per-profile key is `dashboardSharingEnabled` and only boolean true grants access.
- Locate the new row by scan ID or its placeholder. Stop selecting the original subject. Check that the subject and address are absent in the response and UI. Keep the existing provider, score, domain review and export assertions.
- Uncheck the setting. Verify both request types deny access on the next poll and the UI drops received records. Clearing site state alone cannot revoke extension permission.

Athena is independent of this permission. Its managed endpoint still accepts the current question, an empty history and optional structured evidence. No API change is required to accept this payload.
