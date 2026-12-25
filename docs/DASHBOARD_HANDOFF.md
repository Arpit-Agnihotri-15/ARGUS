# Website handoff · Dashboard summary v1

**Website integration is pending.** The extension change affects [useBridge.js](../aegis-site/src/useBridge.js), [evidence.ts](../aegis-site/src/evidence.ts) and [extension-smoke.mjs](../aegis-site/tests/extension-smoke.mjs). No website code or workflow is changed. Coordinate the smoke-test update before merging the combined integration. The [integration run](https://github.com/Arpit-Agnihotri-15/ARGUS/actions/runs/51806645180) stopped at [line 120](https://github.com/Arpit-Agnihotri-15/ARGUS/blob/859aadb598feb91b0d79176739bc589034e4a9cc/aegis-site/tests/extension-smoke.mjs#L120) while waiting for the original subject to appear automatically. The new summary always hides the subject.

## What the site should do

1. Keep using `PING` for connectivity. Success tells you the extension is installed. It grants no data access. Only the top-level hosted origin `https://argus-theta-three.vercel.app` can connect. Local development should use mocks. For browser integration tests intercept that exact origin with a local build.
2. On `GET_TELEMETRY` or its alias `GET_SCANS`, handle `{ "ok": false, "code": "SHARING_DISABLED" }` separately from disconnection. Show “Open A.E.G.I.S. → Settings → Share latest scan summary”. Clear previously received records on revocation and stop displaying cached private information. The existing bridge retains records until the user clears or closes it. The site cannot enable sharing.
3. Treat `SHARING_UNAVAILABLE` as a read error. On success consume only `telemetry.lastScan`. A null value means there is no compatible scan yet. Use the random scan ID for deduplication. Each summary covers one scan. The extension sends no backlog.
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

### Popup states in the candidate

These screenshots use synthetic data and simulated Chrome APIs. The website cannot change this setting.

| Default | After the user opts in |
| --- | --- |
| ![Sharing disabled in Settings](images/sharing-off.png) | ![Sharing enabled in Settings](images/sharing-on.png) |

### Test the current site without changing it

From the repository root, after installing the website's locked dependencies and Chromium and building the site, run the optional check below. The second argument is the directory containing the unpacked manifest. It defaults to the extension source directory.

```sh
node aegis-extension/tests/run-dashboard-contract.js aegis-site aegis-extension
```

The check runs the popup and dashboard with local assets and a simulated Chrome runtime. It exercises Gmail and Outlook Web with normal metadata, missing domain checks and an outage paired with high language risk. It checks both revocation responses. Clearing previously displayed rows in the site is separate and still requires a site change.

### Changes for the website branch

| File | Expected behavior |
| --- | --- |
| [useBridge.js](../aegis-site/src/useBridge.js) | If the reply code is `SHARING_DISABLED`, set a connected, sharing-off state, clear received scans and reset the last update time. Keep the connection probe separate from collection. Clear selected details, reports and history derived from revoked data. Handle an empty latest scan after cache clearing. |
| [evidence.ts](../aegis-site/src/evidence.ts) | The current reader accepts the placeholders and scan ID. Preserve the limited-summary schema when labelling exports and evidence sources. A missing timestamp, detail or domain field is unknown. |
| [extension-smoke.mjs](../aegis-site/tests/extension-smoke.mjs) | Before closing the popup, grant permission explicitly in the synthetic profile. Replace the raw-subject locator with the approved placeholder. Retain the score, outage, domain review and provider assertions. Revoke permission and verify the dashboard removes the prior row after the next poll. |

For the smoke test, start each case with sharing off and check both denial responses before granting access. The following selectors work in the offline check.

```js
await popup.locator('[data-tab="settings"]').click();
const sharing = popup.locator("#dashboardSharingEnabled");
await sharing.check();
await popup.getByText(/Sharing is on\./).waitFor();
await page.goto(origin + "/?view=dashboard");
await page.getByText("Scan summary", { exact: true }).last().click();
// Keep the existing score and provider assertions here.
await sharing.uncheck();
await popup.getByText(/Sharing is off\./).waitFor();
```

Keep the popup open until the permission is revoked. For the native test, assert that the controlled subject and sender never appear on the dashboard. Use the schema string to distinguish this contract from the released build. The latest summary ages out after six hours, or after one minute when domain checks need retry.
