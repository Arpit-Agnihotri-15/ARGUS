# Zero-Trust Client-Side Phishing Defense — Prototype

## Load the extension (2 minutes)

1. Open `chrome://extensions`
2. Toggle **Developer mode** (top right)
3. Click **Load unpacked**, select this folder
4. Open Gmail (`mail.google.com`) in a new tab and open any email

You should see nothing happen for known/first-time-but-authenticated senders,
and a colored banner appear for anything scoring below 80.

## What's implemented right now

| Membrane | File | Status |
|---|---|---|
| M0 — Local whitelist | `content.js` (`getContactWhitelist`) | Reads from `chrome.storage.local.contactWhitelist` — currently empty by default, add entries to test the bypass |
| M1 — SPF/DKIM auth | `lib/doh.js` | Checks SPF TXT record via DoH. **Does not verify DKIM alignment of the specific message** — see the file's header comment for why, and the Gmail API upgrade path |
| M2 — Visual similarity | `lib/levenshtein.js`, `lib/confusables.js` | Simplified confusables map — expand with the official UTS #39 table for full coverage |
| M3 — Domain age | `lib/rdap.js` | Uses `rdap.org` as a public bootstrap. **Will hit CORS on many registrars** — see file header for the relay upgrade path |
| Trust score engine | `lib/trustScore.js` | Weights match the pitch deck exactly |

## Phase-by-phase checklist

**Phase 1 (Hrs 0–6) — done in this scaffold, verify and tune:**
- [ ] Test `levenshtein.js` / `confusables.js` against 5–10 real lookalike domains
- [ ] Tune `TYPOSQUAT_SIMILARITY_THRESHOLD` in `trustScore.js` against false positives
- [ ] Confirm DoH calls resolve for real domains (open the extension's service worker console via `chrome://extensions` → "service worker" link)

**Phase 2 (Hrs 6–14) — extend this scaffold:**
- [ ] Verify the Gmail sender-extraction selector still matches (Gmail changes this occasionally — check `span.gD[email]` in DevTools)
- [ ] Add an Outlook Web equivalent selector in `content.js` if you want cross-client support for the demo
- [ ] Style-polish the banner in `styles/banner.css` to match your deck's palette (already seeded with matching colors)

**Phase 3 (Hrs 14–18) — testing:**
- [ ] Build your 20 legit + 20 phishing test set
- [ ] Add a simple `console.table()` logging pass in `background.js` to capture precision/recall
- [ ] Time the pipeline (add `performance.now()` around `scoreSender()`) and confirm sub-150ms

**Phase 4 (Hrs 18–24) — demo prep:**
- [ ] Register (or simulate locally with a hosts-file trick) a real lookalike test domain
- [ ] Rehearse the 6-step demo sequence from the pitch deck, using this extension + popup

## Known limitations (say these proactively to judges — see your pitch deck's "Refined Solutions" slides)

- SPF-only check, not full DKIM alignment (needs Gmail/Graph API — Phase 2+ stretch goal)
- RDAP calls may fail for some TLDs due to CORS (rdap.org bootstrap mitigates most common ones for the demo)
- Confusables map is a hackathon-scale subset, not the full Unicode table
