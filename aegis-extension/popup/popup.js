const OUTCOME_COLORS = {
  SAFE_INBOX: "#1e7d4b",
  WARNING_BANNER: "#c9962c",
  QUARANTINE: "#c0392b"
};
const OUTCOME_LABELS = {
  SAFE_INBOX: "Safe Inbox",
  WARNING_BANNER: "Inbox + Warning",
  QUARANTINE: "Quarantine"
};

const contentEl = document.getElementById("content");
const scanBtn = document.getElementById("scanBtn");
const consentPanel = document.getElementById("consentPanel");
const consentEmailEl = document.getElementById("consentEmail");
const historySection = document.getElementById("historySection");
const historyList = document.getElementById("historyList");
const settingsToggle = document.getElementById("settingsToggle");
const settingsPanel = document.getElementById("settingsPanel");
const autoScanCheckbox = document.getElementById("autoScanCheckbox");

let activeTabId = null;
let currentEmail = null;

// ---------- Gauge (speedometer) ----------

function buildGaugeSVG(score) {
  // Semicircle gauge, 0-100 mapped to 180deg-0deg (left to right)
  const angle = 180 - (score / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 90, cy = 90, r = 72;
  const needleX = cx + r * Math.cos(rad);
  const needleY = cy - r * Math.sin(rad);

  const arc = (startAngle, endAngle, color) => {
    const toXY = (deg) => {
      const a = (deg * Math.PI) / 180;
      return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    };
    const [x1, y1] = toXY(startAngle);
    const [x2, y2] = toXY(endAngle);
    const largeArc = Math.abs(startAngle - endAngle) > 180 ? 1 : 0;
    return `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 0 ${x2} ${y2}" stroke="${color}" stroke-width="16" fill="none" stroke-linecap="round"/>`;
  };

  return `
    <svg viewBox="0 0 180 100" width="180" height="100">
      ${arc(180, 108, "#c0392b")}
      ${arc(108, 72, "#c9962c")}
      ${arc(72, 0, "#1e7d4b")}
      <line x1="${cx}" y1="${cy}" x2="${needleX}" y2="${needleY}" stroke="#182a4e" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="6" fill="#182a4e"/>
    </svg>
  `;
}

// ---------- Rendering ----------

const CATEGORY_LABELS = { sender: "Sender", content: "Content", links: "Links", platform: "Platform" };

function renderSummaryRows(summary) {
  if (!summary) return "";
  return Object.entries(summary)
    .filter(([, items]) => items && items.length > 0)
    .map(([key, items]) => `
      <div class="pd-summary-row">
        <span class="pd-summary-label">${CATEGORY_LABELS[key]}</span>
        <ul class="pd-summary-items">${items.map(i => `<li>${i.label}</li>`).join("")}</ul>
      </div>
    `).join("");
}

function renderResult(result) {
  const color = OUTCOME_COLORS[result.outcome] || "#8a93a3";
  const label = OUTCOME_LABELS[result.outcome] || result.outcome;
  const v = result.verdict || {};

  const linksHtml = (result.links && result.links.length)
    ? `<div class="pd-links-section">
        <h2>Links in this email (${result.links.length})</h2>
        <ul class="breakdown">
          ${result.links.slice(0, 8).map(l => {
            let host = l.href || l;
            try { host = new URL(l.href || l).hostname; } catch (e) {}
            const textPart = l.text ? ` — "${l.text.slice(0, 30)}"` : "";
            return `<li>${host}${textPart}</li>`;
          }).join("")}
        </ul>
      </div>`
    : "";

  contentEl.innerHTML = `
    <div class="sender">${result.email}</div>
    <div class="pd-gauge-wrap">
      ${buildGaugeSVG(result.score)}
      <div class="pd-gauge-score" style="color:${color}">${result.score}</div>
      <div class="pd-gauge-label" style="color:${color}">${label}</div>
    </div>
    <div class="pd-verdict-box" style="border-color:${color}">
      <span class="pd-verdict-icon">${v.icon || ""}</span>
      <span><strong>${v.title || ""}</strong> — ${v.message || ""}</span>
    </div>
    <div class="pd-summary-rows">${renderSummaryRows(result.summary)}</div>
    ${linksHtml}
  `;
  scanBtn.textContent = "Rescan this email";
}

function renderEmpty(msg) {
  contentEl.innerHTML = `<p class="muted">${msg}</p>`;
}

async function renderHistory(email) {
  const { quarantineLog = [] } = await chrome.storage.local.get("quarantineLog");
  const past = quarantineLog.filter(h => h.email === email);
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

// ---------- Init ----------

async function init() {
  const { autoScanEnabled = true } = await chrome.storage.local.get("autoScanEnabled");
  autoScanCheckbox.checked = autoScanEnabled;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return renderEmpty("Open Gmail or Outlook Web to get started.");
  activeTabId = tab.id;

  chrome.tabs.sendMessage(tab.id, { type: "GET_OPEN_EMAILS" }, async (response) => {
    if (chrome.runtime.lastError || !response || !response.emails || response.emails.length === 0) {
      renderEmpty("Open an email in Gmail to see its trust score here.");
      return;
    }
    currentEmail = response.emails[0];

    const { lastScan } = await chrome.storage.local.get("lastScan");
    if (lastScan && lastScan.email === currentEmail) {
      renderResult(lastScan);
    } else if (autoScanEnabled) {
      renderEmpty("Scanning…");
    } else {
      renderEmpty("Auto-scan is off. Press Scan below to check this email.");
    }
    renderHistory(currentEmail);
  });
}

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
  renderEmpty("Scanning…");
  chrome.tabs.sendMessage(activeTabId, { type: "MANUAL_SCAN", email: currentEmail }, async () => {
    const { lastScan } = await chrome.storage.local.get("lastScan");
    if (lastScan && lastScan.email === currentEmail) {
      renderResult(lastScan);
      renderHistory(currentEmail);
    } else {
      renderEmpty("Scan didn't return a result — try again.");
    }
  });
});

// ---------- Settings ----------

settingsToggle.addEventListener("click", () => {
  settingsPanel.classList.toggle("pd-hidden");
});

autoScanCheckbox.addEventListener("change", () => {
  chrome.storage.local.set({ autoScanEnabled: autoScanCheckbox.checked });
});

init();
