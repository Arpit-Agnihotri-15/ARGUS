/**
 * Offline RFC-style message-header parser for Phase 2 forensic ingestion.
 * It intentionally stops at the header/body boundary and does not retain body text.
 */
(function (root) {
  "use strict";

  const DEFAULT_LIMITS = Object.freeze({
    maxHeaderBytes: 1024 * 1024,
    maxHeaderLines: 5000,
    maxLineLength: 32768
  });

  function parserError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function normalizeLineEndings(rawEml) {
    return rawEml.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function resolveLimits(options) {
    const supplied = options?.limits || {};
    const resolved = {};
    for (const [name, fallback] of Object.entries(DEFAULT_LIMITS)) {
      const alias = name === "maxHeaderBytes" && supplied.maxHeaderBytes === undefined
        ? supplied.maxInputBytes
        : undefined;
      const candidate = supplied[name] === undefined ? alias : supplied[name];
      if (candidate === undefined) {
        resolved[name] = fallback;
        continue;
      }
      const numeric = Number(candidate);
      if (!Number.isFinite(numeric) || numeric < 1) {
        throw parserError("EML_LIMIT_INVALID", `${name} must be a positive finite number.`);
      }
      resolved[name] = Math.trunc(numeric);
    }
    return resolved;
  }

  function scanHeaderBlock(rawEml, limits) {
    const physicalLines = [];
    let start = 0;
    let headerBytes = 0;

    for (let index = 0; index <= rawEml.length; index += 1) {
      const atEnd = index === rawEml.length;
      const isCr = rawEml[index] === "\r";
      const isLf = rawEml[index] === "\n";
      if (!atEnd && !isCr && !isLf) continue;

      const line = rawEml.slice(start, index);
      if (/^[ \t]*$/.test(line)) {
        return { physicalLines, hadHeaderBodySeparator: !atEnd };
      }
      if (line.length > limits.maxLineLength) {
        throw parserError("EML_HEADER_LINE_TOO_LONG", "A header line exceeds the configured length limit.");
      }
      const terminatorBytes = atEnd ? 0 : (isCr && rawEml[index + 1] === "\n" ? 2 : 1);
      headerBytes += utf8ByteLength(line) + terminatorBytes;
      if (headerBytes > limits.maxHeaderBytes) {
        throw parserError("EML_HEADERS_TOO_LARGE", "Header block exceeds the configured size limit.");
      }
      physicalLines.push(line);
      if (physicalLines.length > limits.maxHeaderLines) {
        throw parserError("EML_TOO_MANY_HEADERS", "Header block exceeds the configured line limit.");
      }

      if (isCr && rawEml[index + 1] === "\n") index += 1;
      start = index + 1;
    }

    return { physicalLines, hadHeaderBodySeparator: false };
  }

  function parseEmlHeaders(rawEml, options) {
    if (typeof rawEml !== "string") {
      throw parserError("EML_INPUT_TYPE", "Raw EML input must be a string.");
    }
    const limits = resolveLimits(options);

    const split = scanHeaderBlock(rawEml, limits);
    const physicalLines = split.physicalLines;

    const unfolded = [];
    for (const line of physicalLines) {
      if (/^[ \t]/.test(line)) {
        if (!unfolded.length) {
          throw parserError("EML_ORPHAN_CONTINUATION", "Header continuation appears before a header field.");
        }
        unfolded[unfolded.length - 1] += ` ${line.trim()}`;
      } else if (line) {
        unfolded.push(line);
      }
    }

    const entries = unfolded.map((line, index) => {
      const match = /^([!-9;-~]+):[ \t]*(.*)$/.exec(line);
      if (!match) {
        throw parserError("EML_MALFORMED_HEADER", `Malformed header field at logical line ${index + 1}.`);
      }
      return Object.freeze({
        index,
        name: match[1],
        lowerName: match[1].toLowerCase(),
        value: match[2]
      });
    });

    const byName = Object.create(null);
    for (const entry of entries) {
      (byName[entry.lowerName] ||= []).push(entry.value);
    }

    return Object.freeze({
      entries: Object.freeze(entries),
      getAll(name) {
        return Object.freeze([...(byName[String(name).toLowerCase()] || [])]);
      },
      getFirst(name) {
        return byName[String(name).toLowerCase()]?.[0] ?? null;
      },
      headerCount: entries.length,
      bodyRetained: false,
      hadHeaderBodySeparator: split.hadHeaderBodySeparator
    });
  }

  function utf8ByteLength(value) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(value).length;
    if (typeof Buffer !== "undefined") return Buffer.byteLength(value, "utf8");
    let bytes = 0;
    for (let index = 0; index < value.length; index += 1) {
      const codePoint = value.codePointAt(index);
      if (codePoint <= 0x7f) bytes += 1;
      else if (codePoint <= 0x7ff) bytes += 2;
      else if (codePoint <= 0xffff) bytes += 3;
      else { bytes += 4; index += 1; }
    }
    return bytes;
  }

  const api = { DEFAULT_LIMITS, normalizeLineEndings, resolveLimits, scanHeaderBlock, parseEmlHeaders, utf8ByteLength };
  root.AegisEmlParser = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
