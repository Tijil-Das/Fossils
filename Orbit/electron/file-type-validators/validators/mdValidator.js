'use strict';

const fs = require('fs');
const { detectSignature, isLikelyBinary } = require('../shared/binarySniffer');
const { readHead, tryDecodeUtf8 } = require('../shared/textUtils');

const HEAD_SAMPLE_BYTES = 32768;

/**
 * IMPORTANT CAVEAT (read before relying on this in a security-sensitive
 * way): Markdown has no magic bytes and no required syntax — plain
 * prose with zero special characters is valid CommonMark. That means
 * "is this markdown" can never be proven the way "is this a docx" can;
 * it can only be DISPROVEN by showing the file is clearly something
 * else (a binary format, or an unambiguous full HTML document, etc).
 *
 * isMarkdown() therefore returns true for any file that is:
 *   - decodable as valid UTF-8 text, AND
 *   - not a known binary format (zip/docx/pptx/pdf/png/...), AND
 *   - not an unambiguous full HTML document.
 *
 * If you need to distinguish "confidently looks like markdown" from
 * "merely plain text that isn't disqualified", use
 * getMarkdownConfidence() instead, which scores actual markdown syntax.
 */
async function isMarkdown(filePath) {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return false;

    const head = await readHead(filePath, HEAD_SAMPLE_BYTES);

    if (detectSignature(head)) return false;
    if (isLikelyBinary(head)) return false;

    const text = tryDecodeUtf8(head);
    if (text === null) return false;

    if (isUnambiguousFullHtmlDocument(text)) return false;

    return true;
  } catch {
    return false;
  }
}

function isUnambiguousFullHtmlDocument(text) {
  const sample = text.toLowerCase();
  const hasDoctype = /^\s*<!doctype\s+html/i.test(sample);
  const hasClosedHtmlRoot = /<html[\s>][\s\S]*<\/html>/i.test(sample);
  return hasDoctype || hasClosedHtmlRoot;
}

/**
 * Optional richer signal for callers who want more than a boolean.
 * Scores common markdown syntax (headings, lists, links, emphasis,
 * code fences, blockquotes, tables, horizontal rules) and returns:
 *   { isMarkdown: boolean, confidence: 'high'|'medium'|'low', matched: string[] }
 *
 * "low" confidence still means isMarkdown booleaned to true (plain
 * prose is valid markdown) — it just means we found no markdown-specific
 * syntax to corroborate it, so treat it as "plausibly markdown, but
 * could just as easily be a renamed .txt".
 */
async function getMarkdownConfidence(filePath) {
  const baseValid = await isMarkdown(filePath);
  if (!baseValid) {
    return { isMarkdown: false, confidence: 'low', matched: [] };
  }

  const head = await readHead(filePath, HEAD_SAMPLE_BYTES);
  const text = tryDecodeUtf8(head) || '';
  const matched = [];

  const checks = [
    { name: 'atx-heading', re: /^#{1,6}\s+\S/m },
    { name: 'setext-heading', re: /^[^\n]+\n(=+|-+)\s*$/m },
    { name: 'unordered-list', re: /^\s*[-*+]\s+\S/m },
    { name: 'ordered-list', re: /^\s*\d+\.\s+\S/m },
    { name: 'link', re: /\[[^\]]+\]\([^)]+\)/ },
    { name: 'emphasis', re: /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*)/ },
    { name: 'code-fence', re: /^```/m },
    { name: 'inline-code', re: /`[^`\n]+`/ },
    { name: 'blockquote', re: /^>\s+\S/m },
    { name: 'table', re: /^\|.+\|\s*$\n^\|[\s:|-]+\|\s*$/m },
    { name: 'horizontal-rule', re: /^(-{3,}|\*{3,}|_{3,})\s*$/m },
  ];

  for (const check of checks) {
    if (check.re.test(text)) matched.push(check.name);
  }

  let confidence = 'low';
  if (matched.length >= 3) confidence = 'high';
  else if (matched.length >= 1) confidence = 'medium';

  return { isMarkdown: true, confidence, matched };
}

module.exports = { isMarkdown, getMarkdownConfidence };
