<div align="center">

<img src="aegis-extension/icons/icon128.png" width="84" alt="A.E.G.I.S.">

# ARGUS

**A.E.G.I.S. · Anti-Phishing Email Gateway & Intelligence System**

Inspect suspicious messages in Gmail and Outlook Web, review the evidence behind a warning, and export a report.

[![Download extension](https://img.shields.io/badge/Download-AEGIS.zip-087F5B?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/Arpit-Agnihotri-15/ARGUS/releases/latest/download/AEGIS.zip)
[![Release](https://img.shields.io/github/v/release/Arpit-Agnihotri-15/ARGUS?style=for-the-badge)](https://github.com/Arpit-Agnihotri-15/ARGUS/releases/latest)

[Installation](#installation) · [Implementation](#implementation) · [Local development](#local-development) · [Contributing](CONTRIBUTING.md)

</div>

## Installation

1. Download [AEGIS.zip](https://github.com/Arpit-Agnihotri-15/ARGUS/releases/latest/download/AEGIS.zip) from the latest release. Extract it to a folder you plan to keep. No Git or Node.js installation is required.
2. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted folder containing `manifest.json`.
4. Refresh Gmail or Outlook Web. Open a non-sensitive test message and inspect the extension popup.

To upgrade, extract the new ZIP into a clean directory, replace the contents of the installed folder, click **Reload** on the extension card and refresh your mail tabs. Unpacked installations require a manual reload.

The extension can read supported webmail pages. Review its [permissions and allowed hosts](aegis-extension/manifest.json) before installation. Optional provider checks may require [Google](aegis-extension/OAUTH_SETUP.md) or [Microsoft](aegis-extension/MICROSOFT_OAUTH_SETUP.md) authorization. Use a test account for evaluation.

## Implementation

```mermaid
flowchart LR
  A[Gmail or Outlook Web] --> B[Content script]
  B --> C[Extension service worker]
  C --> D[Local classifier and evidence checks]
  D --> E[Trust score and explanation]
  E --> F[Banner and popup]
  E --> G[Dashboard and reports]
  G -. Optional question .-> H[Athena API]
```

| Component | Responsibility |
| --- | --- |
| [Content script](aegis-extension/content.js) | Reads visible message details, links and attachment indicators on supported mail pages. |
| [Analysis modules](aegis-extension/lib/) | Evaluate sender identity, lookalike domains, authentication evidence and message language. The bundled TF-IDF logistic regression model runs locally. |
| [Service worker](aegis-extension/background.js) | Coordinates scans, storage, optional network lookups and messages from allowed dashboard origins. |
| [Popup](aegis-extension/popup/) | Explains findings and provides JSON and PDF exports. |
| [Website](aegis-site/) | Provides learning scenarios, an interactive demo and a dashboard for extension evidence. |

**Privacy and limitations.** DNS, domain registration, provider checks and optional AI features can contact external services. Review evidence before sharing it with Athena. Reports may contain personal data. A score is a warning signal, never proof that a message is safe. [Synthetic tests](aegis-extension/TESTING.md) do not establish real-world accuracy.

## Technology stack

![JavaScript, TypeScript, React, Vite, Tailwind CSS, Node.js, Vercel and GitHub Actions](https://skillicons.dev/icons?i=js,ts,react,vite,tailwindcss,nodejs,vercel,githubactions)

The Manifest V3 extension uses JavaScript, HTML and CSS. The React 18 dashboard uses Vite, TypeScript, Tailwind CSS, D3 and GSAP. Vercel hosts the optional Athena endpoint. GitHub Actions tests the extension and publishes a tagged release when the manifest version increases on main.

## Local development

Install Git and Node.js 24 or newer. Load `aegis-extension/` directly through **Load unpacked** for development. The extension needs no build step.

```sh
git clone https://github.com/Arpit-Agnihotri-15/ARGUS.git
cd ARGUS
node aegis-extension/tests/run-tests.js
cd aegis-site
npm ci
npm run dev
```

Open the address printed by Vite. **Explore demo** uses sample data and works without a mailbox. See [CONTRIBUTING.md](CONTRIBUTING.md) for branch conventions, Windows sync, archive layout and release instructions.

## Connect the prototype

1. Download the latest release above or use the local aegis-extension directory. In Chrome or Edge, load the unpacked folder containing manifest.json in Developer mode.
2. Compare its ID with the setup page. Override VITE_EXTENSION_ID in aegis-site/.env.local if needed and restart Vite. The extension must permit the website origin for external messaging.
3. Open the same browser profile's mail tab and dashboard. Check a known non-sensitive message. Compare sender, subject, outcome, findings and action with the extension. Disable it to confirm the dashboard labels the old snapshot disconnected.
4. For deployment set the Vercel project root to aegis-site. Vite alone does not host api/athena.js.

## Messaging and evidence

The bridge probes PING, expects an ok boolean and requests GET_TELEMETRY only while the extension dashboard is active and unpaused. It waits five seconds after each poll and times out individual calls after three seconds. Responses have this shape, with optional fields shown.

```json
{"ok":true,"telemetry":{"scanResultsByEmail":{},"lastScan":{
  "messageId":"example-1","ts":1760000000000,"email":"office@example.org",
  "subject":"Invoice","outcome":"WARNING_BANNER","score":60,
  "summary":{"M2":[{"label":"Lookalike","delta":-20}]},
  "actionAssurance":{"requestedAction":"Payment","decision":"VERIFY","reason":"Account change"},
  "authentication":{"spf":"pass","dkim":"pass","dmarc":"pass"}
}}}
```

The dashboard reads provider results from `messageAuthentication.spf/dkim/dmarc` or `stats.messageSpfStatus/messageDkimStatus/messageDmarcStatus`, with the older `authentication` object as a fallback. Explicitly unavailable provider checks remain unavailable. Domain DNS fields `stats.spfStatus/dkimStatus/dmarcStatus` appear separately. For multi-action results the dashboard uses `actionAssurance.summaryDecision` for charts and retains up to 16 individual actions with up to eight verification steps each. The bridge must forward these fields. A timestamp-free lastScan matching the indexed record retains the indexed time. The site accepts sender and subjectKey aliases, a millisecond timestamp and scores from 0 through 100. Only SAFE_INBOX, WARNING_BANNER and QUARANTINE map to known outcomes. A high score never supplies missing authentication. Records use messageId or internetMessageId, then sender, subject key and time. If time is missing the normalized payload distinguishes updates. Identical records without unique identifiers cannot be distinguished. The sender-indexed extension map can omit earlier messages.

The tab holds up to 250 normalized records, with 512 UTF-16 code units per text field and 100 findings per record. Switching pages retains memory. Reload or clear to discard. Resuming may fetch previous records. Old localStorage history is excluded. Use Delete old history on the dashboard to erase it. Theme is stored locally. QR shares only the dashboard URL. PDFs and JSON can contain private data.

### Investigation exports

Batch JSON and the dashboard PDF follow the current filters. The JSON selection (`aegis.selection.v1`) contains a UTC export time, outcome counts, the mean of available trust scores and the selected records. Each `aegis.scan.v2` record preserves the normalized scan fields. Empty strings, null numbers and UNKNOWN classifications indicate missing or invalid values. Zero is a valid score or point change.

The dashboard associates explicit M0 through M5 prefixes and recognized finding categories with the corresponding membrane. Each `dashboardGrouping[].findingIndexes` list points into the record's zero-based `findings` array. Unmatched findings appear under Other. Coverage counts records with mapped findings or supplied authentication or action fields. These counts cannot establish which extension checks ran. M5 also links to the locally generated evidence record.

The single-record JSON download contains exactly the UTF-8 bytes used for the displayed SHA-256 checksum. Compare with Get-FileHash on Windows or sha256sum on Linux. The digest identifies this normalized snapshot only. It cannot establish authenticity, custody or original email integrity. PDF reports use Unicode escapes and may wrap long fields.

## Athena

Configure server variables from .env.example. POST /api/athena accepts a question, up to six recent history entries and an optional evidence object. The function sends selected data to Gemini. Dashboard exports and simulations do not call it. The existing extension origin and web origin are allowed by default. Override ATHENA_ORIGINS when changing deployment or extension ID.

Origin filtering does not identify callers. ATHENA_CLIENT_TOKEN optionally requires a bearer credential for trusted server clients. Enabling this without updating callers rejects the current unauthenticated contract. Never embed credentials in a public browser bundle. Apply provider spending limits and a trusted identity layer before exposing a paid endpoint. The default quota of 20 requests per ten minutes is per warm instance. Configure both KV_REST_API_URL and KV_REST_API_TOKEN for a shared Redis REST pipeline with fixed windows. A configured quota outage returns 503. Use a proxy that controls forwarded addresses.

## Verify website changes

Run these commands inside aegis-site.

```sh
npm run check
npm run e2e
npm run benchmark
```

Check runs TypeScript on the evidence module, ESLint, Node tests and production build. Browser tests cover 375, 820 and 1366 pixel widths and use installed Chrome locally. CI installs Chromium. API tests mock Gemini and browser tests inject synthetic extension replies. They cannot establish live extension compatibility. The benchmark measures normalization and merging of 250 synthetic records after ten warmups over 100 iterations. It does not evaluate detection accuracy or extension latency.

For a detection study, publish the extension revision, labeled held-out sample counts, collection dates, hardware, provider versions, false positives, false negatives and timing boundaries alongside the results. Keep raw mailbox data out of the repository.

## Visual assets and motion

The globe uses public/earth.bin, a compact sample of Natural Earth land polygons from world-atlas 2.0.2 (land-110m). Each point is a signed little-endian 16-bit longitude and latitude pair in hundredths of a degree. The sample messages are illustrations. They do not represent network traffic. See public/world-atlas-LICENSE.txt for the data package license.

Manrope Latin is served locally from public/fonts under its included license. Animation pauses for background tabs and offscreen globes. The initial rotation setting follows reduced-motion preferences and can be toggled on the globe.

The homepage loads GSAP ScrollTrigger with the home route. Geist headings use the locally bundled font and its license in public/fonts/geist. The scroll effects follow the system motion preference.
