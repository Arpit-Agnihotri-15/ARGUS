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

function wrapText(text, maxChars = 85) {
  const clean = sanitizeAscii(text).replace(/\s+/g, " ").trim();
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines = [];
  let current = "";

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (test.length <= maxChars) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      while (current.length > maxChars) {
        lines.push(current.slice(0, maxChars));
        current = current.slice(maxChars);
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Builds standard PDF 1.4 binary bytes from an array of formatted line objects
 */
function buildPdfFromLines(docLines) {
  const TOP = 730;
  const BOTTOM = 55;
  const LEFT = 45;

  const getLineHeight = (style) => {
    switch (style) {
      case "doc-title":
        return 22;
      case "doc-subtitle":
        return 16;
      case "h1":
        return 18;
      case "h2":
        return 15;
      case "alert":
        return 14;
      case "space":
        return 7;
      case "divider":
        return 10;
      default:
        return 12;
    }
  };

  // Paginate lines
  const pages = [];
  let currentPage = [];
  let currentY = TOP;

  for (const line of docLines) {
    const height = getLineHeight(line.style);
    if (currentY - height < BOTTOM && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      currentY = TOP;
    }
    currentPage.push({ ...line, y: currentY });
    currentY -= height;
  }
  if (currentPage.length > 0) pages.push(currentPage);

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

    for (const item of lines) {
      if (item.style === "space" || !item.text) continue;

      if (item.style === "divider") {
        commands.push(
          `0.80 0.82 0.85 RG 0.75 w ${LEFT} ${item.y + 4} m 567 ${item.y + 4} l S`,
        );
        continue;
      }

      let fontKey = "F1";
      let fontSize = 9;
      let color = "0.15 0.18 0.22"; // default body dark gray
      let indent = LEFT;

      switch (item.style) {
        case "doc-title":
          fontKey = "F2";
          fontSize = 15;
          color = "0.05 0.10 0.20";
          break;
        case "doc-subtitle":
          fontKey = "F1";
          fontSize = 9.5;
          color = "0.35 0.40 0.45";
          break;
        case "h1":
          fontKey = "F2";
          fontSize = 11.5;
          color = "0.04 0.35 0.40"; // deep teal
          break;
        case "h2":
          fontKey = "F2";
          fontSize = 10;
          color = "0.10 0.15 0.25";
          break;
        case "alert-danger":
          fontKey = "F2";
          fontSize = 9.5;
          color = "0.80 0.15 0.15"; // deep red
          break;
        case "alert-warning":
          fontKey = "F2";
          fontSize = 9.5;
          color = "0.75 0.45 0.05"; // amber
          break;
        case "alert-safe":
          fontKey = "F2";
          fontSize = 9.5;
          color = "0.05 0.55 0.35"; // emerald green
          break;
        case "bullet":
          indent = LEFT + 12;
          fontKey = "F1";
          fontSize = 8.5;
          color = "0.20 0.22 0.26";
          break;
        case "field-label":
          fontKey = "F2";
          fontSize = 8.5;
          color = "0.25 0.30 0.35";
          break;
        case "mono":
          fontKey = "F1";
          fontSize = 8;
          color = "0.30 0.35 0.40";
          break;
        default:
          fontKey = "F1";
          fontSize = 8.5;
          color = "0.15 0.18 0.22";
      }

      commands.push(
        `BT /${fontKey} ${fontSize} Tf ${color} rg ${indent} ${item.y} Td (${pdfEscape(item.text)}) Tj ET`,
      );
    }

    // Footer
    commands.push(
      "0.85 0.88 0.90 RG 0.5 w 45 42 m 567 42 l S",
      `BT /F1 7 Tf 0.45 0.50 0.55 rg ${LEFT} 30 Td (Local report - inspect the JSON record for exact Unicode text) Tj ET`,
      `BT /F2 7 Tf 0.04 0.45 0.50 rg 450 30 Td (AICTE Cyber Security Cell) Tj ET`,
    );

    const stream = commands.join("\n");
    const contentId = addObject(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
    pageIds.push(
      addObject(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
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
import { digest, labels } from "../evidence.ts";
export async function report(scans) {
  const lines = [];
  function add(value, style = "body") {
    for (const text of wrapText(value, style === "h1" ? 52 : 80))
      lines.push({ text, style });
  }
  add("A.E.G.I.S. | Email investigation", "h1");
  add(
    "Generated " + new Date().toISOString() + " | " + scans.length + " records",
  );
  add(
    "SHA-256 covers each normalized JSON record. It does not authenticate the sender or prove custody.",
  );
  add(
    "Text is shortened at ingestion. Non-ASCII characters appear as Unicode escapes.",
  );
  for (const [i, scan] of scans.entries()) {
    const e = scan.evidence;
    add(i + 1 + ". " + e.source + " / " + labels[e.outcome], "h1");
    const escape = (v) =>
      JSON.stringify(v).replace(
        /[^\x20-\x7e]/g,
        (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
      );
    for (const [k, v] of Object.entries(e)) {
      if (k === "findings") {
        for (const item of v) add("Finding " + escape(item));
        continue;
      }
      add(k + " = " + (v === "" || v === null ? "Unavailable" : escape(v)));
    }
    add("SHA-256 " + (await digest(scan)));
  }
  return buildPdfFromLines(lines);
}
export async function downloadReport(scans) {
  triggerBrowserDownload(
    await report(scans),
    "AEGIS-" + scans[0].evidence.source + ".pdf",
  );
}
