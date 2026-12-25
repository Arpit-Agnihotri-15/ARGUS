import { explain, origins } from "../evidence.ts";
import { exportName, interpretation } from "../evidence.ts";
function sanitizeAscii(str) {
  return String(str == null ? "" : str)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e]/g, "?");
}

function pdfEscape(str) {
  return sanitizeAscii(str).replace(/([\\()])/g, "\\$1");
}

// Conservative Helvetica and Helvetica Bold advances in ems for printable ASCII.
const charWidth = (c) =>
  "MWmw@%".includes(c)
    ? 1.02
    : /[A-Z]/.test(c)
      ? 0.8
      : /[a-z0-9]/.test(c)
        ? 0.62
        : c === " "
          ? 0.28
          : 1;
function wrapText(text, width) {
  const lines = [];
  let line = "",
    used = 0;
  for (const c of sanitizeAscii(text)) {
    const advance = charWidth(c);
    if (used + advance > width) {
      const cut = line.lastIndexOf(" ") + 1 || line.length;
      lines.push(line.slice(0, cut).trimEnd());
      line = line.slice(cut);
      used = Array.from(line).reduce((sum, char) => sum + charWidth(char), 0);
    }
    line += c;
    used += advance;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Builds standard PDF 1.4 binary bytes from an array of formatted line objects
 */
function buildPdfFromLines(docLines, fonts, renderer) {
  const TOP = 730;
  const BOTTOM = 55;
  const LEFT = 45;

  const pages = [];
  let page = [],
    y = TOP;
  for (const item of docLines) {
    if (item.tint) y -= 8;
    if (
      page.length &&
      (item.breakBefore || y - (item.keep || item.height) < BOTTOM)
    ) {
      pages.push(page);
      page = [];
      y = TOP;
    }
    page.push({ ...item, y });
    y -= item.height;
  }
  if (page.length) pages.push(page);
  const objects = [];
  const addObject = (val) => {
    objects.push(val);
    return objects.length;
  };

  const catalogId = addObject("");
  const pagesId = addObject("");
  const fontRegularId = addObject(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );
  const fontBoldId = addObject(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  );
  const pageIds = [];
  const embedded = renderer?.embedFonts(fonts, addObject) ?? "";

  pages.forEach((lines, pageIdx) => {
    const pageNum = pageIdx + 1;
    const totalPages = pages.length;

    // Header banner and page numbering
    const commands = [
      // Top header banner (deep navy background)
      "0.05 0.10 0.18 rg 0 754 612 38 re f",
      `BT /F2 9 Tf 0.00 0.90 0.60 rg ${LEFT} 768 Td (A.E.G.I.S. EMAIL INVESTIGATION) Tj ET`,
      `BT /F1 8 Tf 1 1 1 rg 465 768 Td (Page ${pageNum} of ${totalPages}) Tj ET`,
      // Thin teal accent line below banner
      "0.00 0.90 0.60 RG 2 w 0 754 m 612 754 l S",
    ];

    for (const {
      text,
      y,
      size,
      bold,
      color,
      bar,
      tint,
      preview,
      native,
    } of lines) {
      if (native) {
        commands.push(renderer.drawRow(native, y));
        continue;
      }
      if (preview) {
        commands.push(
          "q 510 0 0 16 45 " +
            (y - 4) +
            " cm BI /W 1020 /H 32 /CS /RGB /BPC 8 /F [/AHx /DCT] ID\n" +
            preview +
            ">\nEI Q",
        );
        continue;
      }
      if (tint)
        commands.push("0.91 0.96 0.96 rg 45 " + (y - 6) + " 522 20 re f");
      if (bar != null) {
        commands.push("0.87 0.91 0.93 rg 265 " + y + " 302 7 re f");
        commands.push(
          color + " rg 265 " + y + " " + (302 * bar).toFixed(3) + " 7 re f",
        );
      }
      commands.push(
        "BT /" +
          (bold ? "F2" : "F1") +
          " " +
          size +
          " Tf " +
          color +
          " rg " +
          (tint ? 52 : 45) +
          " " +
          y +
          " Td (" +
          pdfEscape(text) +
          ") Tj ET",
      );
    }
    // Footer
    commands.push(
      "0.85 0.88 0.90 RG 0.5 w 45 42 m 567 42 l S",
      `BT /F1 7 Tf 0.45 0.50 0.55 rg ${LEFT} 30 Td (Local report - inspect the JSON record for exact Unicode text) Tj ET`,
      `BT /F2 7 Tf 0.04 0.45 0.50 rg 450 30 Td (ARGUS   /   PRIVATE) Tj ET`,
    );

    const stream = commands.join("\n");
    const contentId = addObject(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
    pageIds.push(
      addObject(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R ${embedded} >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n%AEGIS-FORENSIC\n";
  const offsets = [0];
  objects.forEach((obj, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

function triggerBrowserDownload(bytes, fileName) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
import {
  digest,
  labels,
  overview,
  analysis,
  recommendation,
} from "../evidence.ts";
const ink = "0.06 0.14 0.22",
  teal = "0.02 0.39 0.38",
  muted = "0.28 0.36 0.43";
const palette = {
  QUARANTINE: "0.72 0.16 0.20",
  WARNING_BANNER: "0.62 0.31 0.02",
  SAFE_INBOX: teal,
  UNKNOWN: muted,
};
function literal(v) {
  return v
    ? JSON.stringify(v).replace(
        /[^\x20-\x7e]/g,
        (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
      )
    : "Unavailable";
}
export async function report(scans, batch = scans.length > 1) {
  const lines = [];
  const fonts = new Map();
  let renderer;
  const date = new Date().toISOString();
  function add(value, options = {}) {
    const { size = 10 } = options;
    const chunks = wrapText(value, Math.floor(505 / size));
    chunks.forEach((text, i) =>
      lines.push({
        size,
        color: ink,
        height: size + 3,
        ...options,
        text,
        breakBefore: !i && options.breakBefore,
      }),
    );
  }
  const title = (value) =>
    add(value, { size: 17, height: 26, bold: true, breakBefore: true });
  const section = (value) =>
    add(value, { tint: true, color: teal, height: 18, keep: 40, bold: true });
  const note = (value) => add(value, { size: 9, color: muted, height: 12 });
  if (batch && scans.length > 1) {
    const totals = overview(scans);
    title("Mailbox review");
    note(
      "Selected scans only   /   " +
        date +
        "   /   " +
        [...new Set(scans.map((s) => s.evidence.source))].join(", "),
    );
    add(
      totals.records +
        " records    /    " +
        totals.scored +
        " scored    /    Mean trust " +
        (totals.meanTrust ?? "unavailable"),
      { bold: true, size: 13, height: 32 },
    );
    section("01    Outcome distribution");
    for (const [key, count] of Object.entries(totals.outcomes)) {
      add(labels[key] + "     " + count + " of " + totals.records, {
        bold: true,
        height: 25,
        color: palette[key],
        bar: count / Math.max(1, totals.records),
      });
    }
    section("02    Evidence coverage");
    for (const { id, name } of analysis(
      scans[0]?.evidence ?? { findings: [], domainPolicy: {} },
    ).slice(0, 6)) {
      const count = scans.filter((s) =>
        analysis(s.evidence).some(
          (g) => g.id === id && (g.indexes.length || g.detail),
        ),
      ).length;
      add(id + "   " + name + "    " + count, {
        height: 20,
        bar: count / Math.max(1, totals.records),
        color: teal,
      });
    }
    note(
      "Counts show records with findings or explicit fields. Local checksums are excluded.",
    );
    note(
      "Missing scores are excluded from the mean. Higher scores indicate more trust.",
    );
    add("Review priorities", { bold: true, size: 14, height: 23 });
    add(
      "Start with quarantined messages and warnings. Verify changes to payment details or access requests through a known channel. Review unknown outcomes separately.",
    );
    add(
      "Each record follows in dashboard order. Use its scan or message ID to locate the matching JSON entry.",
    );
  }
  for (const [i, scan] of scans.entries()) {
    const e = scan.evidence;
    title("Record " + (i + 1) + " / " + scans.length + "     " + e.source);
    note(
      "Scan   " +
        (e.timestamp || "Unavailable") +
        "     /     Export   " +
        date,
    );
    for (const [label, value] of [
      ["Subject", e.subject],
      ["From", e.sender],
    ]) {
      const codes = [
        ...new Set(
          [...value]
            .filter((c) => c.codePointAt(0) > 126)
            .map(
              (c) =>
                "U+" +
                c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"),
            ),
        ),
      ];
      if (!codes.length || typeof document === "undefined") {
        add(label + "    " + literal(value), {
          bold: label === "Subject",
          size: 11,
        });
        if (!codes.length) continue;
      }
      const addCodes = () => note(label + " Unicode   " + codes.join(" "));
      if (typeof document !== "undefined") {
        add(label, { bold: true });
        try {
          renderer ??= await import("./reportFonts.js");
          const rows = await renderer.fontRows(value, fonts);
          lines.push(...rows);
          addCodes();
          continue;
        } catch {
          // Offline, unsupported script or unavailable WASM. Keep the readable browser rendering.
        }
        addCodes();
        const canvas = document.createElement("canvas");
        canvas.width = 1020;
        canvas.height = 32;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.font = "20px sans-serif";
          // Preserve combining marks and conjuncts when wrapping multilingual text.
          const characters =
            typeof Intl.Segmenter === "function"
              ? Array.from(
                  new Intl.Segmenter(undefined, {
                    granularity: "grapheme",
                  }).segment(value),
                  (part) => part.segment,
                )
              : Array.from(value);
          const rows = [];
          let line = "";
          for (const character of characters) {
            if (line && ctx.measureText(line + character).width > 1010) {
              rows.push(line);
              line = "";
            }
            line += character;
          }
          if (line) rows.push(line);
          for (const text of rows) {
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, 1020, 32);
            ctx.fillStyle = "#123036";
            ctx.fillText(text, 4, 23, 1010);
            const bytes = atob(
              canvas.toDataURL("image/jpeg", 0.94).split(",")[1],
            );
            lines.push({
              preview: Array.from(bytes, (c) =>
                c.charCodeAt(0).toString(16).padStart(2, "0"),
              ).join(""),
              height: 19,
            });
          }
        }
      } else addCodes();
    }
    for (const prior of scan.history ?? [])
      note(
        "Previous scan " +
          literal(prior.scanId) +
          " / " +
          literal(prior.timestamp) +
          " / " +
          prior.outcome +
          " / " +
          (prior.score ?? "Unavailable"),
      );
    note("Message ID    " + literal(e.messageId));
    note(
      "Scan ID    " +
        literal(e.scanId) +
        "    /    Engine " +
        literal(e.engineVersion),
    );
    note(
      "Mail provider " +
        literal(e.mailProvider) +
        "    /    Worker duration " +
        (e.scanDurationMs === null ? "Unavailable" : e.scanDurationMs + " ms"),
    );
    note("Coverage " + literal(e.scanCoverage.mode));
    for (const key of ["completed", "unavailable"])
      for (const check of e.scanCoverage[key])
        note(key + " / " + literal(check));
    if (e.source === "Simulation")
      note(
        "Example deductions from 100. These teaching weights do not predict live results.",
      );
    add(labels[e.outcome] + "   /   " + e.outcome, {
      bold: true,
      color: palette[e.outcome],
      height: 19,
    });
    add("Trust    " + (e.score === null ? "Unavailable" : e.score + " / 100"), {
      bold: true,
      bar: e.score === null ? null : e.score / 100,
      color: teal,
      height: 16,
    });
    note(
      "Higher trust indicates lower estimated risk. Findings may explain only part of the score.",
    );
    if (e.retryDomainChecks)
      note(
        "Partial scan / Domain lookups incomplete. Rescan in the extension.",
      );
    note(explain(e).text);
    for (const item of origins(e)) note(literal(item));
    for (const item of e.skippedChecks) note("Skipped / " + literal(item));
    note(
      "Local investigation report. A checksum cannot establish authorship or custody.",
    );
    add(recommendation(e), { bold: true, height: 19 });
    section("Membrane analysis    /    " + e.findings.length + " findings");
    note(
      "Dashboard grouping by category. Missing evidence does not indicate a pass.",
    );
    for (const g of analysis(e)) {
      add(g.id + "    " + g.name, {
        bold: true,
        color: teal,
        keep: 31,
        height: 16,
      });
      if (g.detail && ["M0", "M2", "M3"].includes(g.id)) note(g.detail);
      if (g.id === "M1") {
        note(
          "Message SPF " +
            literal(e.spf) +
            "   /   DKIM " +
            literal(e.dkim) +
            "   /   DMARC " +
            literal(e.dmarc),
        );
        if (e.provider || e.authSource)
          note("Provider " + literal(e.provider || e.authSource));
        if (e.authReason) note(literal(e.authReason));
        if (Object.values(e.domainPolicy).some(Boolean))
          note(
            "Domain DNS only   /   SPF " +
              literal(e.domainPolicy.spf) +
              "   DKIM " +
              literal(e.domainPolicy.dkim) +
              "   DMARC " +
              literal(e.domainPolicy.dmarc),
          );
      } else if (g.id === "M4" && e.actions.length) {
        note("Overall decision " + literal(e.decision));
        for (const a of e.actions) {
          add(
            literal(a.label) +
              " / " +
              literal(a.decision) +
              (a.coverage === null
                ? ""
                : " / Evidence coverage " + a.coverage + "%"),
          );
          note("Reason " + literal(a.reason));
          for (const step of a.steps) note("- " + literal(step));
        }
      } else if (g.id === "M4") {
        add(
          "Request " +
            literal(e.action) +
            "   /   Decision " +
            literal(e.decision),
        );
        add("Reason " + literal(e.reason));
      } else if (g.id === "M5") note(interpretation(e, g));
      else if (!g.indexes.length) note(interpretation(e, g));
      if (g.indexes.length && g.id !== "M5") note(interpretation(e, g));
      for (const j of g.indexes) {
        const f = e.findings[j];
        add(
          (f.delta === null ? "Points unavailable" : f.delta + " pts") +
            "  /  " +
            literal(f.category) +
            "  " +
            literal(f.label),
        );
      }
    }
    section("SHA-256    /    Individual JSON file");
    add(await digest(scan).catch(() => "Unavailable"), { size: 9, bold: true });
    note(
      "Unicode identifiers accompany the message fields. See the JSON for original characters.",
    );
    note(
      "Private snapshot   /   512 characters per field   /   Up to 100 findings",
    );
  }
  return buildPdfFromLines(lines, fonts, renderer);
}
export async function downloadReport(scans, batch) {
  triggerBrowserDownload(
    await report(scans, batch),
    exportName(scans, batch, "pdf"),
  );
}
