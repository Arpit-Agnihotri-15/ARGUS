const BASELINE_SCANS = [
  {
    id: "scan-101",
    timestamp: "2026-09-04T15:20:10Z",
    subject: "URGENT: Verify your billing information within 24 hours",
    sender: "security@pаypal-security.com",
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
        label: "Simulated provider reports SPF softfail and DMARC failure",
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
      reason: "Suspicious double extension. File contents were not analyzed.",
    },
  },
  {
    id: "scan-104",
    timestamp: "2026-09-04T11:15:00Z",
    subject: "Aadhaar Card and Bank Proof Required for HR Verification",
    sender: "hr-desk@company-portal-intranet.co",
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
        label:
          "Published DMARC policy is monitoring only. Message authentication unavailable.",
        delta: -14,
      },
    ],
    proofOfAction: {
      action: "Sensitive Identity Document Upload",
      decision: "VERIFY_FIRST",
      reason:
        "Authorization for identity records requires out-of-band confirmation",
    },
  },
  {
    id: "scan-105",
    timestamp: "2026-09-04T09:48:32Z",
    subject: "Your GitHub Security Advisory Notification [Low Severity]",
    sender: "notifications@github.com",
    deductions: [],
    proofOfAction: {
      action: "Standard Notification",
      decision: "ALLOWED",
      reason: "No warning signals in this fictional example",
    },
  },
  {
    id: "scan-106",
    timestamp: "2026-09-04T08:12:19Z",
    subject: "Notion: 3 comments mention you in SIH 2026 Strategy",
    sender: "mail@notion.so",
    deductions: [],
    proofOfAction: {
      action: "Project Link Open",
      decision: "ALLOWED",
      reason: "No suspicious links in this fictional example",
    },
  },
];
export const outcomeFor = (score) =>
  score >= 85 ? "SAFE_INBOX" : score >= 45 ? "WARNING_BANNER" : "QUARANTINE";
export function hasWord(text, word) {
  return text
    .split(/[^\p{L}\p{N}]+/u)
    .join(" ")
    .split(" ")
    .some(
      (_, i, tokens) =>
        tokens.slice(i, i + word.split(" ").length).join(" ") === word,
    );
}
export const examples = BASELINE_SCANS.map((s) => {
  const score = 100 + s.deductions.reduce((v, d) => v + d.delta, 0);
  return {
    messageId: s.id,
    messageAuthentication:
      s.id === "scan-101"
        ? {
            available: true,
            spf: "softfail",
            dmarc: "fail",
            source: "Simulation",
          }
        : undefined,
    ts: Date.parse(s.timestamp),
    subject: s.subject,
    sender: s.sender,
    outcome: outcomeFor(score),
    score,
    actionAssurance: {
      ...s.proofOfAction,
      requestedAction: s.proofOfAction.action,
    },
    summary: Object.groupBy(s.deductions, (d) => d.category),
  };
});

export const study = Array.from({ length: 84 }, (_, i) => {
  const s = examples[i % 6],
    partial = i % 6 === 3,
    mailProvider = (i + Math.floor(i / 6)) % 2 ? "gmail" : "outlook";
  const ts = Date.UTC(
    2026,
    8,
    1 + Math.floor(i / 3),
    7 + ((i * 7) % 15),
    i % 60,
  );
  return {
    ...s,
    mailProvider,
    ts,
    scanId: "fiction-" + i,
    messageId: "example-" + i,
    subject: s.subject + " · Example " + (i + 1),
    messageAuthentication:
      s.messageAuthentication ??
      (partial
        ? { available: false }
        : {
            available: true,
            dkim: "pass",
            dmarc: "pass",
            spf: i % 6 === 2 ? "none" : "pass",
          }),
    scanCoverage: {
      mode: partial ? "partial" : "full",
      completed: ["Language", "Sender"],
      unavailable: partial ? ["Message authentication"] : [],
    },
  };
});
