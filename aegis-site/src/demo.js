const BASELINE_SCANS = [
  {
    id: "scan-101",
    timestamp: "2026-09-04T15:20:10Z",
    subject: "URGENT: Verify your billing information within 24 hours",
    sender: "security@pаypal-security.com",
    score: 15,
    outcome: "QUARANTINE",
    deductions: [
      {
        category: "Lookalike",
        label: "Unicode UTS #39 Cyrillic 'а' homoglyph spoofing paypal.com",
        delta: -25,
      },
      {
        category: "Domain Age",
        label: "Domain registered 3 days ago (RDAP check)",
        delta: -20,
      },
      {
        category: "Urgency",
        label: "Artificial 24-hour urgency language detected",
        delta: -15,
      },
      {
        category: "Authentication",
        label: "SPF softfail and DMARC unaligned",
        delta: -15,
      },
    ],
    proofOfAction: {
      action: "Credential Verification",
      decision: "BLOCKED",
      reason:
        "Unauthenticated sender requesting account credentials under soft-quarantine",
    },
  },
  {
    id: "scan-102",
    timestamp: "2026-09-04T14:45:22Z",
    subject: "Updated Wire Instructions for Project Milestone 3",
    sender: "cfo-office@partner-consulting.net",
    score: 22,
    outcome: "QUARANTINE",
    deductions: [
      {
        category: "BEC / Finance",
        label: "Payment diversion / bank account change request",
        delta: -30,
      },
      {
        category: "Sender Mismatch",
        label:
          "Display-name claimed CFO but Reply-To diverted to external address",
        delta: -25,
      },
      {
        category: "Domain Age",
        label: "Newly observed domain (first seen 12 days ago)",
        delta: -15,
      },
    ],
    proofOfAction: {
      action: "Direct Wire Diversion",
      decision: "BLOCKED",
      reason:
        "Banking detail alteration from unverified domain violating PoA guardrail",
    },
  },
  {
    id: "scan-103",
    timestamp: "2026-09-04T12:30:45Z",
    subject: "Overdue Invoice INV-2026-8890.pdf.exe",
    sender: "billing@freight-logistics-corp.com",
    score: 18,
    outcome: "QUARANTINE",
    deductions: [
      {
        category: "Attachment",
        label: "Dangerous double extension detected: .pdf.exe",
        delta: -35,
      },
      {
        category: "Authentication",
        label: "No SPF record found in Cloudflare DoH lookup",
        delta: -25,
      },
      {
        category: "Content",
        label: "Threatening legal consequences language",
        delta: -12,
      },
    ],
    proofOfAction: {
      action: "Executable File Download",
      decision: "BLOCKED",
      reason: "Trojan masquerading as invoice PDF file format",
    },
  },
  {
    id: "scan-104",
    timestamp: "2026-09-04T11:15:00Z",
    subject: "Aadhaar Card and Bank Proof Required for HR Verification",
    sender: "hr-desk@company-portal-intranet.co",
    score: 38,
    outcome: "WARNING_BANNER",
    deductions: [
      {
        category: "Sensitive Data",
        label: "Government ID / KYC document request from non-standard domain",
        delta: -20,
      },
      {
        category: "Domain Age",
        label: "Domain age 45 days (RDAP)",
        delta: -18,
      },
      {
        category: "Authentication",
        label: "SPF passes but DMARC policy is none (monitoring only)",
        delta: -14,
      },
    ],
    proofOfAction: {
      action: "Sensitive Identity Document Upload",
      decision: "VERIFY_FIRST",
      reason:
        "Authentication passes but authorization for identity records requires out-of-band confirmation",
    },
  },
  {
    id: "scan-105",
    timestamp: "2026-09-04T09:48:32Z",
    subject: "Your GitHub Security Advisory Notification [Low Severity]",
    sender: "notifications@github.com",
    score: 98,
    outcome: "SAFE_INBOX",
    deductions: [],
    proofOfAction: {
      action: "Standard Notification",
      decision: "ALLOWED",
      reason:
        "Cryptographically verified sender identity and pristine domain reputation",
    },
  },
  {
    id: "scan-106",
    timestamp: "2026-09-04T08:12:19Z",
    subject: "Notion: 3 comments mention you in SIH 2026 Strategy",
    sender: "mail@notion.so",
    score: 100,
    outcome: "SAFE_INBOX",
    deductions: [],
    proofOfAction: {
      action: "Project Link Open",
      decision: "ALLOWED",
      reason:
        "Established sender identity, 100% SPF/DKIM alignment, clean links",
    },
  },
];
export const examples = BASELINE_SCANS.map((s) => ({
  messageId: s.id,
  ts: Date.parse(s.timestamp),
  subject: s.subject,
  sender: s.sender,
  outcome: s.outcome,
  score: s.score,
  actionAssurance: {
    ...s.proofOfAction,
    requestedAction: s.proofOfAction.action,
  },
  summary: Object.groupBy(s.deductions, (d) => d.category),
}));
