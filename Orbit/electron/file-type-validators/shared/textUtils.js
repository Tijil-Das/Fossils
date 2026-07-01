'use strict';

const fs = require('fs');

/**
 * Reads up to `numBytes` from the start of a file without loading the
 * whole file into memory. Returns a Buffer that may be shorter than
 * numBytes if the file itself is smaller.
 */
async function readHead(filePath, numBytes) {
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(numBytes);
    const { bytesRead } = await fd.read(buffer, 0, numBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await fd.close();
  }
}

/** Strips a UTF-8 byte order mark if present. */
function stripBOM(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3);
  }
  return buffer;
}

/**
 * Strictly decodes a buffer as UTF-8. Returns null (not throws) if the
 * bytes are not valid UTF-8 — used as a fast, dependency-free way to
 * reject files that merely *look* like text but are actually binary or
 * use an incompatible encoding (e.g. raw UTF-16, Latin-1 with stray
 * high bytes).
 */
function tryDecodeUtf8(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(stripBOM(buffer));
  } catch {
    return null;
  }
}

module.exports = { readHead, stripBOM, tryDecodeUtf8 };
