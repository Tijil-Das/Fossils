/**
 * tursoClient.js
 *
 * Minimal HTTP client for Turso (libSQL over HTTP).
 * Reads credentials from public/Credentials.env via Electron IPC.
 *
 * Target table: personal (in database: orbit-personal-tracks)
 * Schema:
 *   CREATE TABLE `personal` (
 *     `user_id` text PRIMARY KEY,
 *     `plan` JSON,
 *     `achievement` JSON,
 *     `overall_score` JSON,
 *     `last_6_syll_updts` JSON
 *   );
 */

// ── Load credentials synchronously on module init (same pattern as supabaseWithJwt.js)
// Main process reads Credentials.env and returns { url, token } via IPC.
let _cfg = null;
function _getConfig() {
    if (_cfg) return _cfg;
    try {
        const result = window.electron.ipcRenderer.sendSync('get-turso-personal-config');
        _cfg = {
            url:   result?.url   || null,
            token: result?.token || null,
        };
    } catch (e) {
        console.warn('[TursoClient] Failed to load credentials via IPC:', e);
        _cfg = { url: null, token: null };
    }
    return _cfg;
}

/** Returns true if credentials are loaded and valid. */
export function isTursoConfigured() {
    const cfg = _getConfig();
    return !!(cfg.url && cfg.token);
}

/**
 * Execute one or more SQL statements against Turso via the HTTP pipeline API.
 * @param {Array<{sql: string, args?: any[]}>} statements
 * @returns {Promise<object>} Turso response JSON
 */
export async function tursoQuery(statements) {
    const cfg = _getConfig();
    if (!cfg.url || !cfg.token) {
        throw new Error('[TursoClient] Not configured — set TURSO_DB_URL and TURSO_AUTH_TOKEN in public/Credentials.env');
    }

    // Turso HTTP API: POST /v2/pipeline
    const pipelineUrl = cfg.url.replace(/\/$/, '') + '/v2/pipeline';

    const body = {
        requests: statements.map(s => ({
            type: 'execute',
            stmt: {
                sql: s.sql,
                args: (s.args || []).map(v => {
                    if (v === null || v === undefined) return { type: 'null' };
                    if (typeof v === 'number')  return { type: 'integer', value: String(v) };
                    return { type: 'text', value: String(v) };
                }),
            },
        })),
    };

    const resp = await fetch(pipelineUrl, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${cfg.token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
    });

    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`[TursoClient] HTTP ${resp.status}: ${text}`);
    }

    return resp.json();
}

// ─── High-level helpers ───────────────────────────────────────────────────────

/**
 * Ensure a row for the user exists in `personal`.
 * Uses INSERT OR IGNORE so it's safe to call every flush.
 */
export async function ensurePersonalRow(userId) {
    await tursoQuery([{
        sql: 'INSERT OR IGNORE INTO personal (user_id) VALUES (?)',
        args: [userId],
    }]);
}

/**
 * Read the `last_6_syll_updts` column for a user.
 * Returns a parsed JS array, or [] if missing.
 */
export async function readLastSyllUpdts(userId) {
    const resp = await tursoQuery([{
        sql: 'SELECT last_6_syll_updts FROM personal WHERE user_id = ?',
        args: [userId],
    }]);

    try {
        const rows = resp.results?.[0]?.response?.result?.rows;
        if (!rows || rows.length === 0) return [];
        const raw = rows[0]?.[0]?.value;
        if (!raw) return [];
        return JSON.parse(raw);
    } catch {
        return [];
    }
}

/**
 * Write an array of batch objects to `last_6_syll_updts` for a user.
 * @param {string} userId
 * @param {Array<object>} batchArray - up to 6 objects
 */
export async function writeLastSyllUpdts(userId, batchArray) {
    await tursoQuery([{
        sql: 'UPDATE personal SET last_6_syll_updts = ? WHERE user_id = ?',
        args: [JSON.stringify(batchArray), userId],
    }]);
}

/**
 * Read the `plan` column for a user.
 * Returns the parsed JS object, or null if missing.
 */
export async function readPlan(userId) {
    const resp = await tursoQuery([{
        sql: 'SELECT plan FROM personal WHERE user_id = ?',
        args: [userId],
    }]);

    try {
        const rows = resp.results?.[0]?.response?.result?.rows;
        if (!rows || rows.length === 0) return null;
        const raw = rows[0]?.[0]?.value;
        if (!raw) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/**
 * Write (overwrite) the `plan` column for a user.
 * @param {string} userId
 * @param {object} planPayload - { [utcTimestamp]: encodedToken }
 */
export async function writePlan(userId, planPayload) {
    await tursoQuery([{
        sql: 'UPDATE personal SET plan = ? WHERE user_id = ?',
        args: [JSON.stringify(planPayload), userId],
    }]);
}

