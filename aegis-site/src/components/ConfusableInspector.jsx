import { useState, useMemo } from "react";

const CONFUSABLE_PRESETS = [
  {
    label: "PayPal (Cyrillic 'а')",
    domain: "pаypal.com",
    target: "paypal.com",
  },
  {
    label: "Google (Cyrillic 'о's)",
    domain: "gооgle.com",
    target: "google.com",
  },
  {
    label: "Apple (Cyrillic 'ӏ')",
    domain: "appӏe.com",
    target: "apple.com",
  },
  {
    label: "Amazon (Greek 'ο')",
    domain: "amazοn.com",
    target: "amazon.com",
  },
  {
    label: "Microsoft (Clean ASCII)",
    domain: "microsoft.com",
    target: "microsoft.com",
  },
];

export function ConfusableInspector() {
  const [selectedPreset, setSelectedPreset] = useState(CONFUSABLE_PRESETS[0]);
  const [customInput, setCustomInput] = useState("");

  const activeInput = customInput || selectedPreset.domain;

  // Real-time character breakdown
  const characters = useMemo(() => {
    return Array.from(activeInput).map((c) => {
      const codePoint = c.codePointAt(0);
      const isCyrillic = /[\u0400-\u04FF]/.test(c);
      const isGreek = /[\u0370-\u03FF]/.test(c);
      const isCommon = /[.\-_@0-9]/.test(c);
      const hexCode =
        "U+" + codePoint.toString(16).toUpperCase().padStart(4, "0");

      const mapped = {
        а: "a",
        е: "e",
        о: "o",
        р: "p",
        с: "c",
        х: "x",
        ӏ: "l",
        ο: "o",
        α: "a",
        ρ: "p",
      }[c];
      let script = /[a-z]/i.test(c) ? "Latin" : "Other";
      if (isCyrillic) script = "Cyrillic";
      else if (isGreek) script = "Greek";
      else if (isCommon) script = "Common";

      return {
        char: c,
        code: hexCode,
        script: script,
        skeleton: mapped || c,
        spoof: Boolean(mapped),
      };
    });
  }, [activeInput]);

  const hasSpoof = characters.some((c) => c.spoof);
  const spoofCount = characters.filter((c) => c.spoof).length;

  return (
    <div className="bg-panel border border-line rounded-xl p-6 sm:p-8 space-y-6 shadow-xl">
      {/* Header */}
      <div className="border-b border-line pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mono text-xs tracking-widest text-mint mb-2">
            <span className="w-5 h-px bg-current inline-block" />
            SAMPLE CHARACTER MAP
          </div>
          <h3 className="text-2xl sm:text-3xl font-bold text-white">
            Lookalike domain inspector
          </h3>
          <p className="text-muted text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
            Attackers mix Cyrillic and Greek characters with Latin letters to
            forge visually identical phishing domains. This local demo checks a
            limited list of similar characters.
          </p>
        </div>

        <div className="mono text-xs px-3 py-1.5 rounded border border-mint/40 bg-mint/10 text-mint font-semibold shrink-0 self-start sm:self-auto">
          M2 DOMAIN INTELLIGENCE
        </div>
      </div>

      {/* Preset Buttons */}
      <div className="space-y-2">
        <label className="block mono text-xs text-muted tracking-wider uppercase">
          Choose an Attack Scenario or Genuine Brand:
        </label>
        <div className="flex flex-wrap gap-2">
          {CONFUSABLE_PRESETS.map((p) => {
            const isSelected = selectedPreset.label === p.label && !customInput;
            return (
              <button
                key={p.label}
                onClick={() => {
                  setSelectedPreset(p);
                  setCustomInput("");
                }}
                className={`mono text-xs px-3.5 py-2 rounded-md border transition-all flex items-center gap-2 ${
                  isSelected
                    ? "border-mint text-mint bg-panel2 font-bold shadow-sm"
                    : "border-line text-muted hover:text-white bg-panel2/60 hover:bg-panel2"
                }`}
              >
                <span>{p.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Input */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="mono text-xs text-muted uppercase">
            OR TEST YOUR OWN DOMAIN / SENDER ADDRESS:
          </label>
          {customInput && (
            <button
              onClick={() => setCustomInput("")}
              className="mono text-xs text-rose hover:underline"
            >
              Reset to Preset
            </button>
          )}
        </div>
        <input
          maxLength={253}
          aria-label="Domain to inspect"
          type="text"
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value)}
          placeholder="Type or paste any domain (e.g. pаypal.com or amazοn.com)..."
          className="w-full bg-panel2 border border-line rounded-md px-4 py-2.5 text-xs text-white focus:border-mint outline-none mono shadow-inner transition-colors"
        />
      </div>

      {/* Live Verdict Banner */}
      <div
        className={`p-4 rounded-lg border transition-all flex items-start gap-3 ${
          hasSpoof
            ? "bg-rose/10 border-rose/40 text-rose"
            : "bg-mint/10 border-mint/40 text-mint"
        }`}
      >
        <span className="text-xl shrink-0 mt-0.5">{hasSpoof ? "⚠️" : "✓"}</span>
        <div className="space-y-0.5">
          <div className="font-bold text-sm">
            {hasSpoof
              ? `LOOKALIKE FOUND (${spoofCount} Similar Character${spoofCount > 1 ? "s" : ""})`
              : "NO MATCH IN SAMPLE MAP"}
          </div>
          <div className="text-xs opacity-90 leading-relaxed">
            {hasSpoof
              ? `The domain "${activeInput}" contains a possible lookalike. Check the address independently.`
              : `No listed character matched. Domain ownership and safety are unknown.`}
          </div>
        </div>
      </div>

      {/* Character Breakdown Visualizer Cards */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between mono text-xs text-muted">
          <span>CHARACTER-BY-CHARACTER CODEPOINT BREAKDOWN:</span>
          <span>{characters.length} CHARACTERS EVALUATED</span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {characters.map((c, i) => (
            <div
              key={i}
              className={`p-3 rounded-lg border flex flex-col items-center min-w-[76px] transition-all ${
                c.spoof
                  ? "bg-rose/15 border-rose text-rose shadow-md animate-pulse-soft"
                  : "bg-panel2 border-line text-white shadow-sm"
              }`}
            >
              <span className="text-2xl font-bold font-mono my-1">
                {c.char}
              </span>
              <span className="mono text-xs text-muted font-semibold">
                {c.code}
              </span>
              <span
                className={`mono text-xs mt-1 font-bold ${c.spoof ? "text-rose" : "text-mint"}`}
              >
                {c.script}
              </span>
              {c.spoof ? (
                <span className="mono text-xs bg-rose text-white px-1.5 py-0.2 rounded font-bold mt-1.5">
                  LOOKALIKE
                </span>
              ) : (
                <span className="mono text-xs bg-mint/15 text-mint px-1.5 py-0.2 rounded font-medium mt-1.5">
                  NO MATCH
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Zero Cloud Footnote */}
      <div className="border-t border-line pt-4 flex items-center justify-between flex-wrap gap-2 mono text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="text-mint">◆</span> ZERO EXTERNAL API LOOKUPS
          REQUIRED
        </span>
        <span className="text-mint font-semibold">LOCAL EXAMPLE</span>
      </div>
    </div>
  );
}
