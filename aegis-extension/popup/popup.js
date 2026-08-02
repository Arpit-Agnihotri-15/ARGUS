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

chrome.storage.local.get("lastScan", ({ lastScan }) => {
  const container = document.getElementById("content");
  if (!lastScan) return; // keep the default "open an email" message

  const color = OUTCOME_COLORS[lastScan.outcome] || "#8a93a3";
  const label = OUTCOME_LABELS[lastScan.outcome] || lastScan.outcome;

  container.innerHTML = `
    <div class="sender">${lastScan.email}</div>
    <div class="score-row">
      <span class="score-badge" style="background:${color}">${lastScan.score}</span>
      <span>${label}</span>
    </div>
    <ul class="breakdown">
      ${lastScan.breakdown.map(b => `<li>${b.label} (${b.delta > 0 ? "+" : ""}${b.delta})</li>`).join("")}
    </ul>
  `;
});
