import * as hb from "harfbuzzjs";

// Local, static, 400-weight Noto subsets. Both use 1000 units per em.
const specs = {
  dev: ["NotoSansDevanagari-Regular", "-585 -530 1574 1347", 896, -408],
  sans: ["NotoSans-Regular", "-621 -508 2800 1067", 1069, -293],
};
const hex = (n) => n.toString(16).padStart(4, "0");
async function loadFont(key) {
  const response = await fetch("/fonts/" + key + ".ttf");
  if (!response.ok) throw new Error("Report font unavailable");
  const bytes = await response.arrayBuffer();
  const face = new hb.Face(new hb.Blob(bytes));
  if (face.upem !== 1000) throw new Error("Invalid report font");
  return { key, bytes, font: new hb.Font(face) };
}
function shape(font, text) {
  const buffer = new hb.Buffer();
  buffer.addText(text);
  if (/[\u0900-\u097f]/.test(text)) buffer.setScript("Deva");
  buffer.guessSegmentProperties();
  hb.shape(font, buffer);
  const positions = buffer.getGlyphPositions();
  return buffer
    .getGlyphInfos()
    .map(({ codepoint }, i) => ({ id: codepoint, ...positions[i] }));
}
export async function fontRows(value, fonts) {
  const key = /[\u0900-\u097f]/.test(value) ? "dev" : "sans";
  if (!fonts.has(key)) fonts.set(key, await loadFont(key));
  const { font } = fonts.get(key);
  const rows = [];
  // Search grapheme boundaries, shaping each candidate as a complete run.
  // Short subjects take one shaping pass, even in a large batch.
  const segments = Array.from(
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value),
    (s) => s.segment,
  );
  for (let start = 0; start < segments.length;) {
    let low = start + 1,
      high = segments.length,
      end = high;
    let best;
    while (low <= high) {
      const line = segments.slice(start, end).join("");
      const glyphs = shape(font, line);
      if (glyphs.some((g) => !g.id)) throw new Error("Unsupported glyph");
      if (glyphs.reduce((w, g) => w + g.xAdvance, 0) <= 50500) {
        best = { key, line, glyphs, end };
        low = end + 1;
      } else high = end - 1;
      end = Math.floor((low + high) / 2);
    }
    if (!best) throw new Error("Grapheme exceeds available space");
    rows.push({ native: best, height: 19 });
    start = best.end;
  }
  return rows;
}
export function embedFonts(fonts, add) {
  return [...fonts.values()]
    .map(({ key, bytes }) => {
      const [name, bounds, ascent, descent] = specs[key];
      const data =
        Array.from(new Uint8Array(bytes), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("") + ">";
      const file = add(
        `<< /Length ${data.length} /Length1 ${bytes.byteLength} /Filter /ASCIIHexDecode >>\nstream\n${data}\nendstream`,
      );
      const descriptor = add(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${bounds}] /ItalicAngle 0 /Ascent ${ascent} /Descent ${descent} /CapHeight 714 /StemV 80 /FontFile2 ${file} 0 R >>`,
      );
      const child = add(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /CIDToGIDMap /Identity /FontDescriptor ${descriptor} 0 R >>`,
      );
      const id = add(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${child} 0 R] >>`,
      );
      return `/${key} ${id} 0 R`;
    })
    .join(" ");
}
export function drawRow({ key, line, glyphs }, y) {
  const actual = line
    .split("")
    .map((c) => hex(c.charCodeAt(0)))
    .join("");
  const commands = [
    `/Span << /ActualText <feff${actual}> >> BDC BT /${key} 10 Tf 0.06 0.14 0.22 rg`,
  ];
  let x = 4500;
  for (const g of glyphs) {
    commands.push(
      `1 0 0 1 ${(x + g.xOffset) / 100} ${y + g.yOffset / 100} Tm <${hex(g.id)}> Tj`,
    );
    x += g.xAdvance;
  }
  return commands.join("\n") + " ET EMC";
}
