'use strict';

const fs = require('fs');
const { detectSignature } = require('../shared/binarySniffer');
const { readHead } = require('../shared/textUtils');
const { listZipEntries, readZipEntry } = require('../shared/zipReader');

const CONTENT_TYPES_PART = '[Content_Types].xml';
const MAIN_PART = 'word/document.xml';
const DOCX_CONTENT_TYPE = 'wordprocessingml.document';

// Other OOXML content types that should NOT be present as the type
// for word/document.xml — if these show up instead, the file is a
// differently-typed OOXML document mislabeled as .docx.
const CONFLICTING_TYPES = ['presentationml.presentation', 'spreadsheetml.sheet'];

/**
 * Validates that a file is a genuine Word (.docx) OOXML document by:
 *  1. Confirming the ZIP magic bytes (rejects anything not zip-based).
 *  2. Parsing the real ZIP central directory (rejects corrupt/fake zips).
 *  3. Requiring the mandatory OOXML parts to exist (Content_Types + main doc).
 *  4. Reading [Content_Types].xml and confirming it declares
 *     word/document.xml as a wordprocessingml.document part.
 *
 * Returns a Promise<boolean>. Never throws — any failure mode (missing
 * file, corrupt archive, wrong content type) resolves to false.
 */
async function isDocx(filePath) {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size < 22) return false;

    const head = await readHead(filePath, 8);
    if (detectSignature(head) !== 'zip') return false;

    const entries = await listZipEntries(filePath);
    if (!entries) return false;

    const names = new Set(entries.map((e) => e.name));
    if (!names.has(CONTENT_TYPES_PART) || !names.has(MAIN_PART)) return false;

    const ctEntry = entries.find((e) => e.name === CONTENT_TYPES_PART);
    const ctBuffer = await readZipEntry(filePath, ctEntry);
    if (!ctBuffer) return false;

    const ctXml = ctBuffer.toString('utf8');
    if (!ctXml.includes(DOCX_CONTENT_TYPE)) return false;

    // Disambiguate: explicitly confirm the Override entry for
    // word/document.xml itself declares the docx content type, not
    // just that the string appears somewhere in the manifest.
    const overridePattern = new RegExp(
      `PartName="/${MAIN_PART}"[^>]*ContentType="[^"]*${DOCX_CONTENT_TYPE}[^"]*"`
    );
    if (!overridePattern.test(ctXml)) return false;

    // Reject if a conflicting primary content type is also bound to the
    // same main part name (defensive — should be unreachable given the
    // check above, but guards against crafted/ambiguous manifests).
    for (const conflict of CONFLICTING_TYPES) {
      const conflictPattern = new RegExp(`PartName="/${MAIN_PART}"[^>]*ContentType="[^"]*${conflict}[^"]*"`);
      if (conflictPattern.test(ctXml)) return false;
    }

    return true;
  } catch {
    return false;
  }
}

module.exports = { isDocx };
