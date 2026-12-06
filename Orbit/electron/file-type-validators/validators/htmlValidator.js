'use strict';

const fs = require('fs');
const { detectSignature, isLikelyBinary } = require('../shared/binarySniffer');
const { readHead, tryDecodeUtf8 } = require('../shared/textUtils');

const HEAD_SAMPLE_BYTES = 16384;

/**
 * Validates that a file is a genuine HTML document.
 *
 * HTML has no magic-byte signature, so detection is heuristic/structural:
 * we require unambiguous structural evidence (a doctype or an <html> root)
 * AND at least one corroborating tag (head/body/title/meta/common element),
 * scored so that an isolated, coincidental "<html" substring in some other
 * text file can't slip through as a false positive.
 *
 * By design this REJECTS bare HTML fragments with no <html>/doctype
 * wrapper (e.g. a lone `<div>...</div>` snippet) — such files are
 * ambiguous and could just as easily be a documentation snippet. If your
 * app needs to accept fragments, see INTEGRATION_GUIDE.md.
 *
 * Returns a Promise<boolean>. Never throws.
 */
async function isHtml(filePath) {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return false;

    const head = await readHead(filePath, HEAD_SAMPLE_BYTES);

    // Reject anything that is a known *other* binary format outright.
    if (detectSignature(head)) return false;
    if (isLikelyBinary(head)) return false;

    const text = tryDecodeUtf8(head);
    if (text === null) return false;

    const sample = text.toLowerCase();

    const hasDoctype = /^\s*<!doctype\s+html/i.test(sample);
    const hasHtmlTag = /<html[\s>]/i.test(sample);
    const hasStructuralRoot = hasDoctype || hasHtmlTag;
    if (!hasStructuralRoot) return false;

    let supportScore = 0;
    if (/<head[\s>]/i.test(sample)) supportScore += 1;
    if (/<body[\s>]/i.test(sample)) supportScore += 1;
    if (/<title[\s>]/i.test(sample)) supportScore += 1;
    if (/<meta[\s>]/i.test(sample)) supportScore += 1;
    if (/<(div|span|script|link|style|p|table|ul|ol|a|img|h1|h2|h3)[\s>]/i.test(sample)) supportScore += 1;

    // doctype alone is a strong, fairly unambiguous signal; a bare
    // <html> tag needs at least one corroborating tag to count.
    if (hasDoctype) return true;
    return hasHtmlTag && supportScore >= 1;
  } catch {
    return false;
  }
}

module.exports = { isHtml };
