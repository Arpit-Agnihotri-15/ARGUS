# Reporting an A.E.G.I.S. security or privacy concern

If you suspect unintended sharing, pause the affected feature and use synthetic data while investigating. Revoke affected credentials through the issuing provider if you suspect exposure. Keep original evidence in a restricted location.

## Private reporting

Open the repository's [Security tab](https://github.com/Arpit-Agnihotri-15/ARGUS/security). If **Report a vulnerability** is available, use it to contact maintainers privately. Otherwise, ask a maintainer for a private channel through an existing trusted contact. If only a public issue is available, ask for a contact method without describing the incident.

Include the following details privately when available.

- Extension version, dashboard commit, browser version and provider type
- Feature involved, relevant consent settings and whether the issue persists in a clean test profile
- Expected and observed behavior with a small synthetic example
- Data categories potentially affected, approximate time and any containment steps

Use fictional identifiers. Do not send message bodies, raw mail, real addresses, access tokens, API keys, profile archives or unredacted screenshots. An exported scan can contain identifying metadata. A checksum does not remove that information.

## Maintainer triage

Restrict access to the report. Identify the affected revisions and data boundary, then reproduce with synthetic fixtures and mocked services. Distinguish potential exposure from confirmed transfer. Record the result and residual uncertainty privately. Add a behavioral regression check, review all consumers of the data and verify the fix in the packaged extension where relevant. Coordinate disclosure with the reporter and publish only sanitized guidance.

See the [threat model](docs/THREAT_MODEL.md) for acceptance criteria. This guidance makes no commitment about response times or supported release windows.
