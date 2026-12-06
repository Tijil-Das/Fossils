'use strict';

/**
 * resourceSearch.cjs — Smart full-text search over the Supabase `resources_orl` table.
 *
 * Uses a stored Postgres function `search_resources(search_text TEXT)` (see
 * migrations/add_resources_fts.sql) which builds a weighted tsvector inline,
 * ranks with ts_rank_cd, and filters results to those scoring at least 25% of
 * the top rank in the result set.
 *
 * Called via the Supabase REST RPC endpoint so we can send a full CTE query
 * without the limitations of the PostgREST filter DSL.
 */

const vaultManager = require('./vaultManager.cjs');

// ── Config helper ─────────────────────────────────────────────────────────────

function _getSupabaseConfig() {
    const { getEnv } = require('./env.cjs');
    const env = getEnv();
    const url = env?.SUPABASE_URL?.replace(/\/$/, '');
    const key = vaultManager.getSupabaseAnonKey();
    return { url, key };
}

// ── Module ────────────────────────────────────────────────────────────────────

/**
 * Searches the Supabase `resources_orl` table using full-text search.
 *
 * Internally calls the `search_resources` Postgres RPC function which:
 *   - Builds a weighted tsvector: title (A) | tags (B) | description (C)
 *   - Parses the query with websearch_to_tsquery('english', searchText)
 *   - Ranks results with ts_rank_cd
 *   - Filters to rows where rank >= max_rank * 0.25 (relative threshold)
 *   - Hard ceiling of 20 results
 *
 * @param {string|null|undefined} searchText  The user's search string.
 * @returns {Promise<string[]>}               Array of matching resource id strings.
 */
async function searchResources(searchText) {
    if (!searchText || typeof searchText !== 'string') return [];

    const q = searchText.trim();
    if (q.length < 2) return [];

    const { url: SUPABASE_URL, key: ANON_KEY } = _getSupabaseConfig();

    if (!SUPABASE_URL || !ANON_KEY) {
        console.warn('[ResourceSearch] Supabase URL or anon key unavailable — search aborted.');
        return [];
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
        const rpcUrl = `${SUPABASE_URL}/rest/v1/rpc/search_resources`;

        const resp = await fetch(rpcUrl, {
            method: 'POST',
            headers: {
                'apikey':        ANON_KEY,
                'Authorization': `Bearer ${ANON_KEY}`,
                'Content-Type':  'application/json',
            },
            body: JSON.stringify({ search_text: q }),
            signal: controller.signal,
        });

        if (!resp.ok) {
            const body = await resp.text().catch(() => '');
            console.warn(`[ResourceSearch] RPC HTTP ${resp.status}: ${body.slice(0, 120)}`);
            return [];
        }

        const rows = await resp.json();

        if (!Array.isArray(rows)) {
            console.warn('[ResourceSearch] Unexpected RPC response shape.');
            return [];
        }

        // Map to strings and deduplicate
        return [...new Set(rows.map(row => String(row.id)))];

    } catch (err) {
        console.error(`[ResourceSearch] Fetch failed: ${err.message}`);
        return [];
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { searchResources };
