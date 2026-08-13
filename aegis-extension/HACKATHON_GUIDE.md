# A.E.G.I.S. Hackathon Demo Guide

## One-line pitch

A.E.G.I.S. is a privacy-first browser extension that explains phishing risk directly inside Gmail and Outlook before a user clicks a dangerous link or attachment.

## Recommended three-minute demo

1. **Problem:** Explain that ordinary spam filters give users little evidence and phishing can still reach the inbox.
2. **Safe email:** Open an established legitimate message and show the safe result, authentication posture and score calculation.
3. **Suspicious email:** Open a controlled message with a shortened or mismatched link. Show links scanned, unique risky links and total signals.
4. **High-risk email:** Open a controlled phishing simulation using an impersonating domain, urgent language and a risky link. Show soft quarantine.
5. **Privacy and control:** Show scan settings, manual consent and trusted-sender handling.
6. **Evidence and roadmap:** State that automated tests pass, real-world evaluation is the next measurement step, and raw-header authentication is planned.

Keep a screen recording of the same sequence as a backup.

## Claims you can safely make

- Message content is analysed locally and is not uploaded to an A.E.G.I.S. server.
- Domain-only public-record lookups use DNS-over-HTTPS and RDAP.
- The system combines sender posture, domain age, impersonation, content, links and attachment filenames.
- Every score is explainable through visible deductions.
- Trusted contacts still receive message-level protection.
- Gmail and Outlook Web are supported by the prototype.

## Claims to avoid

- Do not say A.E.G.I.S. proves the displayed message passed SPF, DKIM or DMARC.
- Do not describe synthetic benchmark results as real-world accuracy.
- Do not say attachment contents are malware-scanned.
- Do not describe soft quarantine as a server-side folder.
- Do not claim the system is impossible to bypass.

## Simple answers for judges

**How is this different from Gmail's spam filter?**  
A.E.G.I.S. is an additional, user-visible layer. It explains which signals affected the score and treats the platform's spam label as only one input.

**Is it AI?**  
The current prototype is an explainable multi-signal intelligence engine rather than a black-box machine-learning classifier. This keeps decisions fast, private and auditable.

**What happens to private email content?**  
Body text is processed in the browser. Only domain names are used for public DNS and registration-age lookups.

**Why can a trusted contact still be warned?**  
Trusted accounts can be compromised. A.E.G.I.S. accepts sender trust but continues checking the particular message's links, language and attachment filenames.

**What is the main limitation?**  
The browser-page version cannot access raw authentication headers, so it measures SPF/DMARC DNS posture rather than proving a per-message authentication pass.

## Final pre-demo checklist

- Load version 0.23.0 and confirm it in the About tab.
- Refresh the extension and hard-refresh Gmail/Outlook.
- Clear the scan cache before rehearsing.
- Use controlled examples; never send real malicious files or credentials.
- Confirm the safe, warning and soft-quarantine examples in advance.
- Keep the backup recording locally available.
