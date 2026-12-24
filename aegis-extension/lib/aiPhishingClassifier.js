/**
 * A.E.G.I.S. local phishing-language classifier runtime.
 * Executes exported TF-IDF + Logistic Regression weights without a network call.
 */

const AEGIS_AI_INPUT_VERSION = "email-canonical-v1";

function canonicalizeAegisAiEmailText(value, maxCharacters = 4000) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\s*(?:(?:re|fw|fwd)\s*:\s*)+/i, "")
    // Provider redirect URLs and tracking parameters differ even when the
    // visible email is identical. Link safety is evaluated separately by the
    // deterministic link analyzer, so retain only a neutral URL marker here.
    .replace(/\bhttps?:\/\/[^\s<>"']+/gi, " URL ")
    .replace(/\bwww\.[^\s<>"']+/gi, " URL ")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, " EMAIL ")
    // Gmail and Outlook decorate forwarded mail with different transport/UI
    // labels. These labels describe the client, not the author's language.
    .replace(/^\s*-{2,}\s*(?:forwarded|original) message\s*-{2,}\s*$/gim, " ")
    .replace(/^\s*(?:from|sent|date|to|cc|bcc|subject)\s*:\s*.*$/gim, " ")
    .replace(/\b(?:show quoted text|view entire message)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxCharacters);
}

function normalizeAegisAiText(value, maxCharacters = 4000) {
  return canonicalizeAegisAiEmailText(value, maxCharacters)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function fingerprintAegisAiText(value) {
  // Non-identifying deterministic diagnostic used only to compare whether
  // Gmail and Outlook supplied the same canonical model input. It is not a
  // cryptographic evidence hash and the source text is never stored.
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function tokenizeAegisAiText(value, maxCharacters = 4000) {
  return normalizeAegisAiText(value, maxCharacters).match(/[a-zA-Z0-9_]{2,}/g) || [];
}

function sigmoidAegisAi(value) {
  if (value >= 0) {
    const exp = Math.exp(-value);
    return 1 / (1 + exp);
  }
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

function createAegisAiClassifier(model) {
  if (!model || model.modelType !== "tfidf-logistic-regression" || !Array.isArray(model.features)) {
    throw new Error("Unsupported or malformed A.E.G.I.S. AI model.");
  }
  const featureMap = new Map(model.features.map(feature => [feature.term, feature]));
  const maxCharacters = Number(model.tokenizer?.maxTextCharacters) || 4000;
  const explanationStopwords = new Set(["the", "and", "you", "your", "our", "this", "that", "with", "from", "for", "are", "was", "will", "have", "has", "not", "email", "here"]);

  function classify(text) {
    const canonicalInput = normalizeAegisAiText(text, maxCharacters);
    const tokens = canonicalInput.match(/[a-zA-Z0-9_]{2,}/g) || [];
    const counts = new Map();
    const addTerm = term => {
      if (featureMap.has(term)) counts.set(term, (counts.get(term) || 0) + 1);
    };
    for (let index = 0; index < tokens.length; index++) {
      addTerm(tokens[index]);
      if (index + 1 < tokens.length) addTerm(`${tokens[index]} ${tokens[index + 1]}`);
      if (index + 2 < tokens.length) addTerm(`${tokens[index]} ${tokens[index + 1]} ${tokens[index + 2]}`);
    }

    const vectors = [];
    let normSquared = 0;
    for (const [term, count] of counts) {
      const feature = featureMap.get(term);
      const tfidf = (1 + Math.log(count)) * Number(feature.idf);
      vectors.push({ term, tfidf, weight: Number(feature.weight) });
      normSquared += tfidf * tfidf;
    }
    const norm = Math.sqrt(normSquared) || 1;
    let logit = Number(model.intercept) || 0;
    const contributions = [];
    for (const vector of vectors) {
      const contribution = (vector.tfidf / norm) * vector.weight;
      logit += contribution;
      contributions.push({ term: vector.term, contribution });
    }
    const probability = sigmoidAegisAi(logit);
    const thresholds = model.thresholds || { low: 0.50, suspicious: 0.75, high: 0.95 };
    const band = probability >= thresholds.high ? "high" : probability >= thresholds.suspicious ? "suspicious" : probability >= thresholds.low ? "low" : "minimal";
    const explainable = item => item.term.includes(" ") || !explanationStopwords.has(item.term);
    const strongestPhishingTerms = contributions.filter(item => item.contribution > 0 && explainable(item))
      .sort((a, b) => b.contribution - a.contribution).slice(0, 5);
    const strongestSafeTerms = contributions.filter(item => item.contribution < 0 && explainable(item))
      .sort((a, b) => a.contribution - b.contribution).slice(0, 3);
    return {
      available: vectors.length > 0,
      reason: vectors.length ? undefined : "No model vocabulary matched the available text.",
      modelName: model.modelName,
      modelType: model.modelType,
      probability: vectors.length ? probability : null,
      probabilityPercent: vectors.length ? Math.round(probability * 1000) / 10 : null,
      band: vectors.length ? band : "unavailable",
      inputVersion: AEGIS_AI_INPUT_VERSION,
      inputFingerprint: fingerprintAegisAiText(canonicalInput),
      inputCharacters: canonicalInput.length,
      tokensAnalyzed: tokens.length,
      matchedFeatures: vectors.length,
      strongestPhishingTerms,
      strongestSafeTerms,
      localOnly: true,
      limitation: "Linguistic-risk estimate only; combine with sender, authentication, link and infrastructure evidence."
    };
  }
  return { classify, model };
}

if (typeof module !== "undefined") {
  module.exports = {
    AEGIS_AI_INPUT_VERSION,
    canonicalizeAegisAiEmailText,
    normalizeAegisAiText,
    tokenizeAegisAiText,
    fingerprintAegisAiText,
    sigmoidAegisAi,
    createAegisAiClassifier
  };
}
