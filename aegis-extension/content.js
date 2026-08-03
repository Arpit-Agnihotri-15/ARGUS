/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * v0.3 additions:
 * - Soft quarantine: QUARANTINE-outcome messages have their body collapsed
 *   behind a warning screen instead of just showing a banner above them.
 *   NOTE (documented, not hidden): this does NOT move the message to a real
 *   folder/label — a browser extension can't do that without write access
 *   via the Gmail API (OAuth). This is the client-side-only equivalent:
 *   nothing renders until the user actively chooses to reveal it. Moving
 *   it to a real "Quarantine" label is a documented Phase-2+ stretch goal.
 * - Segmented score bar visual replaces the plain-text score in the banner.
 * - Quarantine history log: every QUARANTINE result is appended to
 *   chrome.storage.local.quarantineLog so the popup can show "previously
 *   flagged" history for a sender.
 * - Auto-scan can be toggled off in the popup; when off, scanning only
 *   happens on explicit user consent via the popup's Scan button.
 */

const OTP_REGEX = /\b\d{4,8}\b/;
const DEBOUNCE_MS = 400;
const isGmail = location.hostname === "mail.google.com";
const isOutlook = location.hostname.startsWith("outlook.");

// ---------- Sender extraction ----------

function extractSendersGmail() {
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => ({
    email: el.getAttribute("email"),
    containerEl: el.closest(".adn, .gs, .gE") || el.parentElement,
    bodyEl: (el.closest(".adn, .gs, .gE") || el.parentElement)?.querySelector(".a3s, .ii.gt"),
    keyEl: el
  }));
}

function extractSendersOutlook() {
  const candidates = Array.from(
    document.querySelectorAll('[role="main"] [title*="@"], [role="main"] span[title*="@"]')
  );
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  return candidates
    .map(el => {
      const match = (el.getAttribute("title") || el.textContent || "").match(emailPattern);
      if (!match) return null;
      const containerEl = el.closest('[role="listitem"], [role="region"]') || el.parentElement;
      return {
        email: match[0],
        containerEl,
        bodyEl: containerEl?.querySelector('[role="document"], .allowTextSelection'),
        keyEl: el
      };
    })
    .filter(Boolean);
}

function extractSenders() {
  if (isGmail) return extractSendersGmail();
  if (isOutlook) return extractSendersOutlook();
  return [];
}

function findSenderByEmail(email) {
  return extractSenders().find(s => s.email.toLowerCase() === email.toLowerCase());
}

// ---------- Settings & whitelist ----------

async function getSettings() {
  const { autoScanEnabled = true } = await chrome.storage.local.get("autoScanEnabled");
  return { autoScanEnabled };
}

async function getContactWhitelist() {
  const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
  return new Set(contactWhitelist.map(e => e.toLowerCase()));
}

async function logQuarantineEvent(email, result) {
  const { quarantineLog = [] } = await chrome.storage.local.get("quarantineLog");
  quarantineLog.unshift({ email, score: result.score, ts: Date.now(), breakdown: result.breakdown });
  await chrome.storage.local.set({ quarantineLog: quarantineLog.slice(0, 100) }); // cap history size
}

// ---------- UI: segmented score bar ----------

function buildScoreBar(score) {
  const wrap = document.createElement("div");
  wrap.className = "pd-scorebar-wrap";
  wrap.innerHTML = `
    <svg viewBox="0 0 220 26" class="pd-scorebar" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="8" width="88" height="10" rx="5" fill="#c0392b" opacity="0.85"></rect>
      <rect x="88" y="8" width="70" height="10" fill="#c9962c" opacity="0.85"></rect>
      <rect x="158" y="8" width="62" height="10" rx="5" fill="#1e7d4b" opacity="0.85"></rect>
      <circle cx="${Math.max(4, Math.min(216, score / 100 * 220))}" cy="13" r="7" fill="#182a4e" stroke="#fff" stroke-width="2"></circle>
      <text x="${Math.max(14, Math.min(200, score / 100 * 220))}" y="6" font-size="9" fill="#23262b" text-anchor="middle" font-family="Arial">${score}</text>
    </svg>
  `;
  return wrap;
}

// ---------- UI: badge ----------

const OUTCOME_COLORS = {
  SAFE_INBOX: "#1e7d4b",
  WARNING_BANNER: "#c9962c",
  QUARANTINE: "#c0392b"
};

function buildBadge(result) {
  const badge = document.createElement("span");
  badge.className = "pd-badge";
  badge.style.background = OUTCOME_COLORS[result.outcome] || "#8a93a3";
  badge.textContent = result.score;
  badge.title = `Trust score: ${result.score}/100`;
  return badge;
}

// ---------- UI: warning banner (Category: WARNING_BANNER) ----------

function buildBanner(result) {
  const banner = document.createElement("div");
  banner.className = `pd-banner pd-${result.outcome.toLowerCase()}`;
  banner.innerHTML = `
    <div class="pd-banner-header">
      <span class="pd-banner-title">Caution — unfamiliar sender</span>
    </div>
  `;
  banner.appendChild(buildScoreBar(result.score));
  const sub = document.createElement("div");
  sub.className = "pd-banner-subtitle";
  sub.textContent = "This sender is new or partially unverified. Avoid clicking links unless you were expecting this email.";
  banner.appendChild(sub);
  const list = document.createElement("ul");
  list.className = "pd-banner-breakdown";
  list.innerHTML = result.breakdown.map(b => `<li>${b.label}${b.delta ? ` (${b.delta > 0 ? "+" : ""}${b.delta})` : ""}</li>`).join("");
  banner.appendChild(list);
  return banner;
}

// ---------- UI: soft quarantine overlay (Category: QUARANTINE) ----------

function buildQuarantineOverlay(result, onReveal) {
  const overlay = document.createElement("div");
  overlay.className = "pd-quarantine-overlay";
  overlay.innerHTML = `
    <div class="pd-q-icon">⚠</div>
    <div class="pd-q-title">High-risk sender — content hidden</div>
    <div class="pd-q-subtitle">Trust score ${result.score}/100. Multiple risk signals were detected.</div>
    <ul class="pd-q-breakdown">
      ${result.breakdown.map(b => `<li>${b.label}</li>`).join("")}
    </ul>
    <div class="pd-q-actions">
      <button class="pd-q-btn pd-q-reveal">View anyway</button>
      <button class="pd-q-btn pd-q-trust">Trust this sender</button>
    </div>
  `;
  overlay.querySelector(".pd-q-reveal").addEventListener("click", () => onReveal(false));
  overlay.querySelector(".pd-q-trust").addEventListener("click", async () => {
    const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
    if (!contactWhitelist.includes(result.email)) contactWhitelist.push(result.email);
    await chrome.storage.local.set({ contactWhitelist });
    onReveal(true);
  });
  overlay.appendChild(buildScoreBar(result.score));
  return overlay;
}

// ---------- Scoring pipeline ----------

function scoreSenderAsync(senderEmail, isKnownContact) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(
      { type: "SCORE_SENDER", payload: { senderEmail, isKnownContact } },
      response => resolve(response && response.ok ? response.result : null)
    );
  });
}

async function processSender({ email, containerEl, bodyEl, keyEl }, force = false) {
  if (!email || !containerEl) return;

  if (!force) {
    if (keyEl.dataset.pdScanned === email) return;
    const { autoScanEnabled } = await getSettings();
    if (!autoScanEnabled) return; // wait for explicit manual scan via popup
  }
  keyEl.dataset.pdScanned = email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const result = await scoreSenderAsync(email, isKnownContact);
  if (!result) return;
  result.email = email;

  if (!containerEl.querySelector(":scope > .pd-badge-wrap")) {
    const wrap = document.createElement("span");
    wrap.className = "pd-badge-wrap";
    wrap.appendChild(buildBadge(result));
    containerEl.prepend(wrap);
  }

  const bodyText = containerEl.textContent || "";
  const looksLikeOtp = OTP_REGEX.test(bodyText.slice(0, 400));

  if (result.outcome === "QUARANTINE" && bodyEl && !bodyEl.dataset.pdQuarantined) {
    bodyEl.dataset.pdQuarantined = "true";
    bodyEl.style.display = "none";
    const overlay = buildQuarantineOverlay(result, (trusted) => {
      bodyEl.style.display = "";
      overlay.remove();
    });
    bodyEl.parentElement.insertBefore(overlay, bodyEl);
    await logQuarantineEvent(email, result);
  } else if (result.outcome === "WARNING_BANNER" && !(looksLikeOtp && result.score >= 70)) {
    containerEl.prepend(buildBanner(result));
  }

  chrome.storage.local.set({ lastScan: { email, ...result, ts: Date.now() } });
}

async function scanAll() {
  const senders = extractSenders();
  for (const s of senders) processSender(s);
}

// ---------- Messages from popup ----------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_OPEN_EMAILS") {
    sendResponse({ emails: extractSenders().map(s => s.email) });
    return;
  }
  if (message.type === "MANUAL_SCAN") {
    const target = findSenderByEmail(message.email);
    if (target) {
      delete target.keyEl.dataset.pdScanned; // clear cache flag so it re-scans
      processSender(target, true).then(() => sendResponse({ ok: true }));
      return true; // async response
    }
    sendResponse({ ok: false });
  }
});

// ---------- Debounced observer ----------

let debounceTimer = null;
const observer = new MutationObserver(() => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(scanAll, DEBOUNCE_MS);
});
observer.observe(document.body, { childList: true, subtree: true });

scanAll();
