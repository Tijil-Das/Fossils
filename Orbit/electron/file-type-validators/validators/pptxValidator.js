'use strict';

const fs = require('fs');
const { detectSignature } = require('../shared/binarySniffer');
const { readHead } = require('../shared/textUtils');
const { listZipEntries, readZipEntry } = require('../shared/zipReader');

const CONTENT_TYPES_PART = '[Content_Types].xml';
const MAIN_PART = 'ppt/presentation.xml';
const PPTX_CONTENT_TYPE = 'presentationml.presentation';

const CONFLICTING_TYPES = ['wordprocessingml.document', 'spreadsheetml.sheet'];

/**
 * Validates that a file is a genuine PowerPoint (.pptx) OOXML document.
 * Mirrors the docx validator's approach: real ZIP structure + the
 * mandatory OOXML parts + an explicit content-type declaration tying
 * ppt/presentation.xml to the presentationml.presentation type.
 *
 * Returns a Promise<boolean>. Never throws.
 */
async function isPptx(filePath) {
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
    if (!ctXml.includes(PPTX_CONTENT_TYPE)) return false;

    const overridePattern = new RegExp(
      `PartName="/${MAIN_PART}"[^>]*ContentType="[^"]*${PPTX_CONTENT_TYPE}[^"]*"`
    );
    if (!overridePattern.test(ctXml)) return false;

    for (const conflict of CONFLICTING_TYPES) {
      const conflictPattern = new RegExp(`PartName="/${MAIN_PART}"[^>]*ContentType="[^"]*${conflict}[^"]*"`);
      if (conflictPattern.test(ctXml)) return false;
    }

    return true;
  } catch {
    return false;
  }
}

module.exports = { isPptx };
