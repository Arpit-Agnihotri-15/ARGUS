/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * v0.5: links are now extracted as {href, text} pairs (not just href) so
 * the background pipeline can run the full link-reputation check (Membrane
 * 2 extended to link destinations). The in-page banner/quarantine overlay
 * now render the categorized Sender/Content/Links/Platform summary plus a
 * synthesized plain-English verdict line, instead of one flat bullet list.
 */

const DEBOUNCE_MS = 400;
const isGmail = location.hostname === "mail.google.com";
const isOutlook = location.hostname.startsWith("outlook.");

// ---------- Native spam-flag detection ----------

function isGmailSpamContext() {
  const inSpamFolder = location.hash.includes("#spam");
  const nearbyBanner = Array.from(document.querySelectorAll("div, span"))
    .some(el => el.textContent && el.textContent.includes("identified as spam in the past"));
  return inSpamFolder || nearbyBanner;
}

function isOutlookJunkContext() {
  return /junk|spam/i.test(location.hash) || /junk\s*email/i.test(document.title);
}

// ---------- Sender + content + link extraction ----------

function extractLinksFrom(bodyEl) {
  if (!bodyEl) return [];
  return Array.from(bodyEl.querySelectorAll("a[href]"))
    .map(a => ({ href: a.href, text: (a.textContent || "").trim() }))
    .filter(l => l.href && l.href.startsWith("http"))
    .slice(0, 25);
}

function extractSendersGmail() {
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => {
    const containerEl = el.closest(".adn, .gs, .gE") || el.parentElement;
    const bodyEl = containerEl?.querySelector(".a3s, .ii.gt");
    const subjectEl = document.querySelector("h2.hP");
    return {
      email: el.getAttribute("email"),
      containerEl,
      bodyEl,
      keyEl: el,
      contentText: `${subjectEl?.textContent || ""} ${bodyEl?.textContent?.slice(0, 2000) || ""}`,
      links: extractLinksFrom(bodyEl),
      nativeSpamFlag: isGmailSpamContext()
    };
  });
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
      const bodyEl = containerEl?.querySelector('[role="document"], .allowTextSelection');
      return {
        email: match[0],
        containerEl,
        bodyEl,
        keyEl: el,
        contentText: bodyEl?.textContent?.slice(0, 2000) || "",
        links: extractLinksFrom(bodyEl),
        nativeSpamFlag: isOutlookJunkContext()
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
  await chrome.storage.local.set({ quarantineLog: quarantineLog.slice(0, 100) });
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
  badge.title = `Trust score: ${result.score}/100 — ${result.verdict?.message || ""}`;
  return badge;
}

// ---------- UI: categorized summary (shared by banner + quarantine overlay) ----------

const CATEGORY_LABELS = { sender: "Sender", content: "Content", links: "Links", platform: "Platform" };

function buildSummaryRows(summary) {
  const rows = document.createElement("div");
  rows.className = "pd-summary-rows";
  Object.entries(summary).forEach(([key, items]) => {
    if (!items || items.length === 0) return;
    const row = document.createElement("div");
    row.className = "pd-summary-row";
    row.innerHTML = `
      <span class="pd-summary-label">${CATEGORY_LABELS[key]}</span>
      <ul class="pd-summary-items">${items.map(i => `<li>${i.label}</li>`).join("")}</ul>
    `;
    rows.appendChild(row);
  });
  return rows;
}

function buildVerdictBlock(result) {
  const v = result.verdict || {};
  const block = document.createElement("div");
  block.className = `pd-verdict pd-verdict-${result.outcome.toLowerCase()}`;
  block.innerHTML = `
    <span class="pd-verdict-icon">${v.icon || ""}</span>
    <span class="pd-verdict-text"><strong>${v.title || ""}</strong> — ${v.message || ""}</span>
  `;
  return block;
}

// ---------- UI: warning banner ----------

function buildBanner(result) {
  const banner = document.createElement("div");
  banner.className = `pd-banner pd-${result.outcome.toLowerCase()}`;
  banner.appendChild(buildVerdictBlock(result));
  banner.appendChild(buildScoreBar(result.score));
  banner.appendChild(buildSummaryRows(result.summary));
  return banner;
}

// ---------- UI: soft quarantine overlay ----------

function buildQuarantineOverlay(result, onReveal) {
  const overlay = document.createElement("div");
  overlay.className = "pd-quarantine-overlay";

  overlay.appendChild(buildVerdictBlock(result));
  overlay.appendChild(buildScoreBar(result.score));
  overlay.appendChild(buildSummaryRows(result.summary));

  const actions = document.createElement("div");
  actions.className = "pd-q-actions";
  actions.innerHTML = `
    <button class="pd-q-btn pd-q-reveal">View anyway</button>
    <button class="pd-q-btn pd-q-trust">Trust this sender</button>
  `;
  actions.querySelector(".pd-q-reveal").addEventListener("click", () => onReveal(false));
  actions.querySelector(".pd-q-trust").addEventListener("click", async () => {
    const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
    if (!contactWhitelist.includes(result.email)) contactWhitelist.push(result.email);
    await chrome.storage.local.set({ contactWhitelist });
    onReveal(true);
  });
  overlay.appendChild(actions);

  return overlay;
}

// ---------- Scoring pipeline ----------

function scoreSenderAsync(payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: "SCORE_SENDER", payload }, response =>
      resolve(response && response.ok ? response.result : null)
    );
  });
}

async function processSender(sender, force = false) {
  const { email, containerEl, bodyEl, keyEl, contentText, links, nativeSpamFlag } = sender;
  if (!email || !containerEl) return;

  if (!force) {
    if (keyEl.dataset.pdScanned === email) return;
    const { autoScanEnabled } = await getSettings();
    if (!autoScanEnabled) return;
  }
  keyEl.dataset.pdScanned = email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const result = await scoreSenderAsync({ senderEmail: email, isKnownContact, contentText, nativeSpamFlag, links });
  if (!result) return;
  result.email = email;
  result.links = links;

  if (!containerEl.querySelector(":scope > .pd-badge-wrap")) {
    const wrap = document.createElement("span");
    wrap.className = "pd-badge-wrap";
    wrap.appendChild(buildBadge(result));
    containerEl.prepend(wrap);
  }

  const looksLikeOtp = /\b\d{4,8}\b/.test((containerEl.textContent || "").slice(0, 400));

  if (result.outcome === "QUARANTINE" && bodyEl && !bodyEl.dataset.pdQuarantined) {
    bodyEl.dataset.pdQuarantined = "true";
    bodyEl.style.display = "none";
    const overlay = buildQuarantineOverlay(result, () => {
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
      delete target.keyEl.dataset.pdScanned;
      processSender(target, true).then(() => sendResponse({ ok: true }));
      return true;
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
