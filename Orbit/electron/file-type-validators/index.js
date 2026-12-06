'use strict';

const { isDocx } = require('./validators/docxValidator');
const { isPptx } = require('./validators/pptxValidator');
const { isHtml } = require('./validators/htmlValidator');
const { isMarkdown, getMarkdownConfidence } = require('./validators/mdValidator');

const VALIDATORS = {
  docx: isDocx,
  pptx: isPptx,
  html: isHtml,
  htm: isHtml,
  md: isMarkdown,
  markdown: isMarkdown,
};

/**
 * Unified entry point: validate that `filePath`'s ACTUAL content matches
 * the `expectedType` the app thinks it is (typically derived from the
 * file's extension or from a user-facing "upload as..." selector).
 *
 * @param {string} filePath - absolute or relative path to the file on disk
 * @param {string} expectedType - one of: 'docx' | 'pptx' | 'html' | 'htm' | 'md' | 'markdown'
 *                                 (leading dot and case are ignored, so '.DOCX' works too)
 * @returns {Promise<boolean>}
 * @throws {Error} only if expectedType is not a recognized type — this is
 *                  a programmer error (typo'd type string), not a file
 *                  validation outcome, so it throws instead of returning false.
 */
async function validateFileType(filePath, expectedType) {
  const key = String(expectedType || '').toLowerCase().replace(/^\./, '');
  const validator = VALIDATORS[key];
  if (!validator) {
    throw new Error(
      `validateFileType: no validator registered for type "${expectedType}". ` +
        `Supported: ${Object.keys(VALIDATORS).join(', ')}`
    );
  }
  return validator(filePath);
}

module.exports = {
  validateFileType,
  isDocx,
  isPptx,
  isHtml,
  isMarkdown,
  getMarkdownConfidence,
};
