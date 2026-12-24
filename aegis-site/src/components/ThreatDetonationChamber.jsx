import { layerNames } from "../evidence.ts";
import { useState, useEffect, useRef } from "react";

const ATTACK_SCENARIOS = [
  {
    id: "homoglyph",
    sender: "service@pаypal.com",
    displayName: "PayPal Security Support",
    subject: "URGENT: Your account access has been limited within 24 hours",
    body: "We detected unauthorized access attempts from a foreign IP address. You must verify your login credentials immediately to avoid account suspension: https://pаypal.com/restore-access",
    attackVector:
      "Unicode Cyrillic 'а' (U+0430) + Artificial Urgency + Credential Harvesting",
    shields: [
      {
        name: "Sender history",
        status: "FAILED",
        delta: "-0",
        note: "Unknown sender address (not in local contacts)",
      },
      {
        name: "Mail authentication",
        status: "FAILED",
        delta: "-15",
        note: "SPF softfail and DMARC alignment failure",
      },
      {
        name: "Domain registration",
        status: "FAILED",
        delta: "-20",
        note: "Domain registered 4 days ago on Namecheap",
      },
      {
        name: "Lookalike characters",
        status: "INTERCEPTED",
        delta: "-25",
        note: "Detected Cyrillic 'а' (U+0430) masquerading as Latin 'a'",
      },
      {
        name: "Language signals",
        status: "INTERCEPTED",
        delta: "-12",
        note: "High urgency cue score (24-hour suspension threat)",
      },
      {
        name: "Requested action",
        status: "BLOCKED",
        delta: "QUARANTINE",
        note: "Do not share credentials",
      },
    ],
    verdict: "QUARANTINE",
    actionDecision: "BLOCKED",
  },
  {
    id: "bec",
    sender: "cfo-office@consulting-group.net",
    displayName: "Robert Chen (CFO)",
    subject: "Revised Wire Transfer Instructions for Vendor Milestone 3",
    body: "Hi team, please find our updated bank account routing instructions for today's remittance. Our primary account is under statutory audit. Do not delay wire transfer.",
    attackVector:
      "Executive Display-Name Impersonation + Banking Account Diversion",
    shields: [
      {
        name: "Sender history",
        status: "FAILED",
        delta: "-0",
        note: "First-time observed address from external domain",
      },
      {
        name: "Mail authentication",
        status: "FAILED",
        delta: "-25",
        note: "Display-name claimed CFO but Reply-To diverted externally",
      },
      {
        name: "Domain registration",
        status: "FAILED",
        delta: "-15",
        note: "Newly observed domain registered 12 days ago",
      },
      {
        name: "Lookalike characters",
        status: "PASSED",
        delta: "-0",
        note: "Clean ASCII characters",
      },
      {
        name: "Language signals",
        status: "INTERCEPTED",
        delta: "-10",
        note: "High financial pressure and payment rerouting rhetoric",
      },
      {
        name: "Requested action",
        status: "BLOCKED",
        delta: "-28",
        note: "Payment change requires independent verification",
      },
    ],
    verdict: "QUARANTINE",
    actionDecision: "BLOCKED",
  },
  {
    id: "trojan",
    sender: "billing@freight-logistics-fast.org",
    displayName: "Global Freight Billing",
    subject: "OVERDUE INVOICE INV-8890 - Legal Action Pending",
    body: "Please review the attached statement immediately to avoid legal summons and immediate penalty charges.",
    attackVector: "Decoy Double Extension (.pdf.exe) + Coercive Legal Language",
    shields: [
      {
        name: "Sender history",
        status: "FAILED",
        delta: "-0",
        note: "Unrecognized sender",
      },
      {
        name: "Mail authentication",
        status: "FAILED",
        delta: "-20",
        note: "No SPF record published (Cloudflare DoH lookup)",
      },
      {
        name: "Domain registration",
        status: "FAILED",
        delta: "-15",
        note: "Domain age 18 days",
      },
      {
        name: "Lookalike characters",
        status: "PASSED",
        delta: "-0",
        note: "Clean ASCII",
      },
      {
        name: "Attachment Scanner",
        status: "INTERCEPTED",
        delta: "-35",
        note: "Dangerous double-extension (.pdf.exe executable payload)",
      },
      {
        name: "Requested action",
        status: "BLOCKED",
        delta: "QUARANTINE",
        note: "Avoid opening this file. Only its name was checked.",
      },
    ],
    verdict: "QUARANTINE",
    actionDecision: "BLOCKED",
  },
  {
    id: "clean",
    sender: "mail@notion.so",
    displayName: "Notion",
    subject: "3 comments mention you in SIH 2026 Strategy",
    body: "Your team members have left feedback in the project document. Click below to view the latest revisions.",
    attackVector:
      "Benign Transactional Notification · Verified Cryptographic Identity",
    shields: [
      {
        name: "Sender history",
        status: "PASSED",
        delta: "+0",
        note: "Known trusted contact in local address history",
      },
      {
        name: "Mail authentication",
        status: "PASSED",
        delta: "+0",
        note: "SPF pass, DKIM RSA-2048 valid, DMARC aligned",
      },
      {
        name: "Domain registration",
        status: "PASSED",
        delta: "+0",
        note: "Established domain registered 10+ years ago",
      },
      {
        name: "Lookalike characters",
        status: "PASSED",
        delta: "+0",
        note: "Standard Latin ASCII script",
      },
      {
        name: "Language signals",
        status: "PASSED",
        delta: "+0",
        note: "Clean collaborative language tone",
      },
      {
        name: "Requested action",
        status: "ALLOWED",
        delta: "ALLOWED",
        note: "Standard informational read operation allowed",
      },
    ],
    verdict: "SAFE_INBOX",
    actionDecision: "ALLOWED",
  },
];

const titles = [
  "Lookalike domain",
  "Payment request",
  "Disguised attachment",
  "Team update",
];
const advice = [
  "Open the service from a saved bookmark. The sender uses a Cyrillic letter in the domain.",
  "Call the supplier on a known number before changing bank details.",
  "Leave the attachment closed. The last extension is .exe, even though the filename includes .pdf.",
  "Open the workspace directly if you were expecting this update.",
];
export function ThreatDetonationChamber({ initial = 0 }) {
  const [index, select] = useState(initial);
  const [choice, answer] = useState("");
  const [step, show] = useState(0);
  const scenario = ATTACK_SCENARIOS[index];
  const pending = useRef();
  useEffect(() => () => clearInterval(pending.current), []);
  function play(value) {
    clearInterval(pending.current);
    answer(value);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(6);
      return;
    }
    show(0);
    let i = 0;
    pending.current = setInterval(() => {
      show(++i);
      if (i === 6) clearInterval(pending.current);
    }, 185);
  }
  const done = step === 6;
  const trust =
    100 +
    scenario.shields
      .slice(0, step)
      .reduce((n, d) => n + (Number(d.delta) || 0), 0);
  const [compare, setCompare] = useState(false);
  return (
    <div className="lab">
      <p className="kicker">Phishing simulator · fictional inbox</p>
      <h2>
        Would you trust <em>this email?</em>
      </h2>
      <p className="lede">
        Choose a message. Decide whether to proceed, then see what six checks
        reveal.
      </p>
      <div className="samples grid-flow-dense">
        {titles.map((label, i) => (
          <button
            key={label}
            aria-pressed={i === index}
            onClick={() => {
              clearInterval(pending.current);
              select(i);
              answer("");
              show(0);
            }}
          >
            <span>{label}</span>
            <small aria-hidden="true">
              {
                ["Account access", "Bank details", "Invoice file", "Workspace"][
                  i
                ]
              }
            </small>
          </button>
        ))}
      </div>
      <div className="experiment">
        <div className="mail" key={index}>
          <div className="audit-note">
            <b>Inbox / Fictional webmail</b>
            <p role="status">
              {done
                ? trust < 45
                  ? "High risk · Keep closed"
                  : trust < 85
                    ? "Warning · Verify first"
                    : "Low risk · Check the request"
                : step
                  ? "Reviewing evidence…"
                  : "Choose an action below to scan"}
            </p>
            <meter
              min="0"
              max="100"
              low="45"
              high="85"
              optimum="100"
              value={trust}
              aria-label="Illustrative trust"
            />{" "}
            {step ? trust + "/100" : "Pending"}
          </div>
          <div className="flex gap-3 items-center">
            <span className="avatar">{scenario.displayName[0]}</span>
            <div>
              <strong>{scenario.displayName}</strong>
              <p className="caption">{scenario.sender}</p>
            </div>
          </div>
          <h3>{scenario.subject}</h3>
          <p>{scenario.body}</p>
          <div className="question">
            <span>What would you do?</span>
            <div className="flex flex-wrap gap-2 mt-3">
              {["Proceed", "Verify first"].map((value) => (
                <button
                  key={value}
                  className="control"
                  aria-pressed={choice === value}
                  onClick={() => play(value)}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="checks">
          <div className="flex justify-between items-center gap-3">
            <h3>Sample deductions from 100</h3>
            <button className="text-action" onClick={() => play("scan")}>
              {done ? "Replay" : "Run simulation"} ↗
            </button>
          </div>
          {scenario.shields.map((check, i) => (
            <details
              key={index + ":" + i + ":" + (step > i)}
              onClick={(e) => {
                if (step <= i) e.preventDefault();
              }}
            >
              <summary aria-disabled={step <= i}>
                <span>{check.name}</span>
                <b
                  className={
                    step <= i
                      ? "text-muted"
                      : ["PASSED", "ALLOWED"].includes(check.status)
                        ? "text-mint"
                        : "text-rose"
                  }
                >
                  {step > i ? check.status + "  +" : "—"}
                </b>
              </summary>
              {step > i && (
                <p>
                  {check.note}{" "}
                  {Number(check.delta) !== 0 && Number.isFinite(+check.delta)
                    ? check.delta + " points"
                    : ""}
                </p>
              )}
            </details>
          ))}
          <div aria-live="polite" className="verdict">
            {done ? (
              <>
                <strong>
                  {scenario.actionDecision} · Trust{" "}
                  {100 +
                    scenario.shields.reduce(
                      (v, d) => v + (Number(d.delta) || 0),
                      0,
                    )}
                  /100
                </strong>
                <p>
                  {choice === "Proceed" && index !== 3
                    ? "Pause before proceeding. "
                    : ""}
                  {advice[index]}
                </p>
                <button
                  className="control"
                  aria-expanded={compare}
                  onClick={() => setCompare(!compare)}
                >
                  Compare messages
                </button>
                {compare &&
                  ATTACK_SCENARIOS.map((item) => (
                    <p key={item.id}>
                      <b>{item.displayName}</b> ·{" "}
                      {100 +
                        item.shields.reduce(
                          (n, d) => n + (Number(d.delta) || 0),
                          0,
                        )}
                      /100 · {item.attackVector}
                    </p>
                  ))}
                <details>
                  <summary>Investigation guide</summary>
                  {layerNames.map((name, i) => (
                    <p key={name}>
                      M{i} · {name}
                    </p>
                  ))}
                </details>
                <details>
                  <summary>Why this result?</summary>
                  {scenario.attackVector}
                </details>
              </>
            ) : choice ? (
              "Checking the sample…"
            ) : (
              "Your choice only runs a simulation. No links or attachments open."
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
