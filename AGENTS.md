# Working on A.E.G.I.S. in ARGUS

A.E.G.I.S. helps recipients assess a message and decide whether a requested action has enough supporting evidence. Review those decisions separately.

## Start here

- Read [CONTRIBUTING.md](CONTRIBUTING.md) and check `git status --short --branch` and `git rev-parse HEAD`. Compare with the current remote base before branching. Preserve other contributors' work.
- Use the [architecture](docs/ARCHITECTURE.md) to locate the producer, consumers and exports of any field you change. The [baseline](docs/ENGINEERING_BASELINE.md) records the inspected revision. The [roadmap](docs/ROADMAP.md) lists proposed work.
- Keep changes scoped to the request. The extension runs from `aegis-extension/`. The dashboard has its own build in `aegis-site/`. Release and optional sync tools live in `scripts/`.

## Protect mailbox data

Use synthetic fixtures and mock external services by default. Use private evaluation cases only with specific authorization and a defined study plan. Keep mailbox data, credentials, raw headers, study exports, browser profiles and private research out of Git, logs and PRs. Follow [SECURITY.md](SECURITY.md) for sensitive reports.

Review every outbound field, including conversation history, against the user's current consent. An allowed origin alone does not grant permission to share records. Document permission, retention, destination and deletion changes. Check the [threat model](docs/THREAT_MODEL.md) for the affected boundary.

## Preserve decision semantics

- Distinguish DNS policy publication, provider-reported authentication, message risk and authorization. A high score or completed challenge cannot authorize a sensitive action.
- Bind evidence and overrides to the intended message. When correspondence is uncertain, keep the uncertainty visible. Never turn missing information into a pass or an accusation.
- Preserve evidence source, availability, limitations and schema versions through the popup, dashboard and reports. Athena may explain results. It must never change deterministic decisions.
- Keep the comparison model, preprocessing, scoring rules, thresholds and fixtures fixed during stabilization. For a separately scoped change, preserve the old reference and compare both versions on identical cases. Do not regenerate expected results merely to pass checks.

## Verify and hand off

1. For documentation, verify links, commands and release claims against the target revision. Review the staged diff and run `git diff --cached --check`.
2. Before functional corrections, capture the [executable baseline](docs/ENGINEERING_BASELINE.md#executable-baseline). For each correction, show a failing synthetic case on the original code and a passing case on the fix. Assert observable behavior, including what leaves the extension.
3. Run the affected suites and cross-component checks. Record revision, environment, commands, outcomes, failures and skipped checks. Separate fixture results from live validation. Report counts and denominators.
4. Stage only intended files. Follow the branch and review process in CONTRIBUTING.md. Respect publication scope and repository protections. Check the committed revision before packaging. A documentation change needs no manifest bump.
