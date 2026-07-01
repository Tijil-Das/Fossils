'use strict';

const fs = require('fs');
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const EOCD_FIXED_SIZE = 22;
const MAX_COMMENT_SIZE = 65535;

/**
 * Locates the End Of Central Directory record by scanning backward from
 * the end of the file (it may be preceded by a variable-length comment,
 * so we search the maximum possible window).
 */
async function findEOCD(fd, fileSize) {
  const searchSize = Math.min(fileSize, EOCD_FIXED_SIZE + MAX_COMMENT_SIZE);
  const start = fileSize - searchSize;
  const buf = Buffer.alloc(searchSize);
  await fd.read(buf, 0, searchSize, start);

  for (let i = buf.length - EOCD_FIXED_SIZE; i >= 0; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      return { buffer: buf, offset: i };
    }
  }
  return null;
}

/**
 * Lists entries in the ZIP central directory.
 * Returns null if the file is not a parseable ZIP (including ZIP64
 * archives, which this lightweight reader intentionally does not
 * support — OOXML files this small never need ZIP64, so encountering
 * one here is itself a signal something is off).
 */
async function listZipEntries(filePath) {
  let fd;
  try {
    const stat = await fs.promises.stat(filePath);
    if (stat.size < EOCD_FIXED_SIZE) return null;

    fd = await fs.promises.open(filePath, 'r');
    const eocd = await findEOCD(fd, stat.size);
    if (!eocd) return null;

    const { buffer: eocdBuf, offset } = eocd;
    const totalEntries = eocdBuf.readUInt16LE(offset + 10);
    const cenSize = eocdBuf.readUInt32LE(offset + 12);
    const cenOffset = eocdBuf.readUInt32LE(offset + 16);

    if (cenOffset === 0xffffffff || cenSize === 0xffffffff) {
      return null; // ZIP64 — unsupported by design
    }
    if (cenOffset + cenSize > stat.size) {
      return null; // malformed / truncated archive
    }

    const cenBuf = Buffer.alloc(cenSize);
    await fd.read(cenBuf, 0, cenSize, cenOffset);

    const entries = [];
    let pos = 0;
    for (let i = 0; i < totalEntries; i++) {
      if (pos + 46 > cenBuf.length) break;
      if (cenBuf.readUInt32LE(pos) !== CEN_SIG) break;

      const method = cenBuf.readUInt16LE(pos + 10);
      const compressedSize = cenBuf.readUInt32LE(pos + 20);
      const uncompressedSize = cenBuf.readUInt32LE(pos + 24);
      const nameLen = cenBuf.readUInt16LE(pos + 28);
      const extraLen = cenBuf.readUInt16LE(pos + 30);
      const commentLen = cenBuf.readUInt16LE(pos + 32);
      const localHeaderOffset = cenBuf.readUInt32LE(pos + 42);

      const nameStart = pos + 46;
      if (nameStart + nameLen > cenBuf.length) break;
      const name = cenBuf.toString('utf8', nameStart, nameStart + nameLen);

      entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
      pos = nameStart + nameLen + extraLen + commentLen;
    }
    return entries;
  } catch {
    return null;
  } finally {
    if (fd) await fd.close();
  }
}

/**
 * Reads and decompresses a single ZIP entry's content.
 * Returns null if the entry can't be read (corrupt, unsupported
 * compression method, etc.) rather than throwing — callers treat null
 * as "validation fails", which is the safe default.
 */
async function readZipEntry(filePath, entry) {
  if (!entry) return null;
  let fd;
  try {
    fd = await fs.promises.open(filePath, 'r');

    const localHeader = Buffer.alloc(30);
    await fd.read(localHeader, 0, 30, entry.localHeaderOffset);
    if (localHeader.readUInt32LE(0) !== LOC_SIG) return null;

    const nameLen = localHeader.readUInt16LE(26);
    const extraLen = localHeader.readUInt16LE(28);
    const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;

    const compressed = Buffer.alloc(entry.compressedSize);
    await fd.read(compressed, 0, entry.compressedSize, dataStart);

    if (entry.method === 0) {
      return compressed; // stored, no compression
    }
    if (entry.method === 8) {
      return zlib.inflateRawSync(compressed); // deflate
    }
    return null; // unsupported method (rare in OOXML files)
  } catch {
    return null;
  } finally {
    if (fd) await fd.close();
  }
}

module.exports = { listZipEntries, readZipEntry };
