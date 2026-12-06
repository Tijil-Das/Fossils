'use strict';

/**
 * validate.js
 *
 * Validates incoming SQL before forwarding to Turso.
 *
 * Two layers of validation:
 *   1. Operation-level: only INSERT, UPDATE, DELETE, CREATE TABLE IF NOT EXISTS
 *   2. Table-level: only tables listed in that database's allowedTables set
 *                   (defined in databases.js — add new tables there)
 *
 * HOW TO ALLOW A NEW TABLE:
 *   → Open databases.js, find the right db entry, add the table to allowedTables.
 *   → No changes needed here.
 *
 * HOW TO ALLOW A NEW SQL OPERATION TYPE (rare):
 *   → Add a regex to ALLOWED_PREFIXES below.
 */

// Permitted SQL operation prefixes (case-insensitive)
const ALLOWED_PREFIXES = [
  /^insert\s+/i,
  /^insert\s+or\s+replace\s+/i,
  /^update\s+/i,
  /^delete\s+from\s+/i,
  /^create\s+table\s+if\s+not\s+exists\s+/i,
];

// These must never appear anywhere in the SQL
const BLOCKED_KEYWORDS = [
  /\bselect\b/i,
  /\bdrop\b/i,
  /\balter\b/i,
  /\btruncate\b/i,
  /\battach\b/i,
  /\bdetach\b/i,
  /--/,      // SQL line comment
  /;.*\S/,  // multiple statements
];

/**
 * @param {string} sql
 * @param {Array}  args
 * @param {Set<string>} allowedTables - from databases.js for this db key
 * @returns {string|null} error message, or null if valid
 */
function validateWriteBody(sql, args, allowedTables) {
  if (typeof sql !== 'string' || sql.trim().length === 0) {
    return 'sql must be a non-empty string';
  }

  const trimmed = sql.trim();

  // 1. Blocked keywords
  for (const pattern of BLOCKED_KEYWORDS) {
    if (pattern.test(trimmed)) {
      return `SQL contains disallowed pattern: ${pattern}`;
    }
  }

  // 2. Must start with an allowed operation
  const hasAllowedPrefix = ALLOWED_PREFIXES.some((p) => p.test(trimmed));
  if (!hasAllowedPrefix) {
    return 'SQL operation not permitted. Only INSERT, UPDATE, DELETE, CREATE TABLE IF NOT EXISTS allowed.';
  }

  // 3. Table must be in the allowedTables set for this database
  const tableMatch = trimmed.match(
    /(?:into|from|update|exists)\s+([a-z_][a-z0-9_]*)/i
  );
  if (!tableMatch) {
    return 'Could not determine target table from SQL';
  }
  const table = tableMatch[1].toLowerCase();
  if (!allowedTables.has(table)) {
    return `Table "${table}" is not in the allowed list for this database. Add it to databases.js.`;
  }

  // 4. Args must be array
  if (!Array.isArray(args)) {
    return 'args must be an array';
  }

  return null;
}

module.exports = { validateWriteBody };
