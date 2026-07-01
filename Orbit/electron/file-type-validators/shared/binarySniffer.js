'use strict';

/**
 * Known binary "magic number" signatures. Used to positively identify
 * formats that are NOT the one we're validating for (negative evidence),
 * and to refuse to treat known binary formats as text (html/md).
 */
const SIGNATURES = [
  { type: 'zip', bytes: [0x50, 0x4b, 0x03, 0x04] }, // also covers docx/pptx/xlsx
  { type: 'zip', bytes: [0x50, 0x4b, 0x05, 0x06] }, // empty zip
  { type: 'zip', bytes: [0x50, 0x4b, 0x07, 0x08] }, // spanned zip
  { type: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { type: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { type: 'gzip', bytes: [0x1f, 0x8b] },
  { type: 'ole-cfb', bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }, // legacy .doc/.ppt/.xls
  { type: 'exe', bytes: [0x4d, 0x5a] }, // MZ
  { type: 'elf', bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { type: 'rar', bytes: [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07] },
  { type: '7z', bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] },
  { type: 'riff', bytes: [0x52, 0x49, 0x46, 0x46] }, // RIFF container (WEBP/WAV/AVI)
  { type: 'bmp', bytes: [0x42, 0x4d] },
];

/**
 * Returns the detected signature "type" string, or null if no known
 * binary signature matches the start of the buffer.
 */
function detectSignature(buffer) {
  for (const sig of SIGNATURES) {
    if (buffer.length >= sig.bytes.length && sig.bytes.every((b, i) => buffer[i] === b)) {
      return sig.type;
    }
  }
  return null;
}

/**
 * Heuristic: does this buffer look like binary data rather than text?
 * - Any NUL byte is treated as a strong binary signal (legitimate UTF-8/
 *   ASCII text files essentially never contain NUL).
 * - Otherwise, a high ratio of non-printable/control bytes (excluding
 *   common whitespace: \t \n \r and ESC for ANSI-colored logs) is treated
 *   as binary.
 */
function isLikelyBinary(buffer, sampleSize = 1024) {
  const len = Math.min(buffer.length, sampleSize);
  if (len === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < len; i++) {
    const byte = buffer[i];
    if (byte === 0x00) return true;
    const isCommonWhitespace = byte === 0x09 || byte === 0x0a || byte === 0x0d;
    const isControl = byte < 0x20 && !isCommonWhitespace && byte !== 0x1b;
    if (isControl) suspicious++;
  }
  return suspicious / len > 0.1;
}

module.exports = { detectSignature, isLikelyBinary };
