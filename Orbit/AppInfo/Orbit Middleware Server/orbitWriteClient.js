/**
 * orbitWriteClient.js  (Electron app side)
 *
 * Drop-in replacement for direct Turso write calls in the Orbit Electron app.
 * Paste this file into your electron/ folder.
 *
 * READ operations (SELECT) still go directly from Electron to Turso.
 * Only WRITE operations go through this middleware.
 *
 * ─── SETUP ───────────────────────────────────────────────────────────────────
 *
 * 1. Set MIDDLEWARE_URL to your subdomain.
 * 2. Wire getSupabaseToken() to your Supabase session (see comment below).
 * 3. Replace write call sites throughout the app (see examples below).
 *
 * ─── USAGE EXAMPLES ──────────────────────────────────────────────────────────
 *
 * Single write (waits for confirmation):
 *   const { orbitWrite } = require('./orbitWriteClient');
 *   await orbitWrite('main', {
 *     sql:  `DELETE FROM devices WHERE device_id = ?`,
 *     args: [machineId],
 *   });
 *
 * Single write, fire-and-forget (non-critical, no wait):
 *   await orbitWrite('main', { sql: `...`, args: [...] }, { fireAndForget: true });
 *
 * Batch write (feedEngine background sync — replaces turso.batch()):
 *   const { orbitBatch } = require('./orbitWriteClient');
 *   await orbitBatch('main', queries);  // queries = [{ sql, args }, ...]
 *
 * Different database:
 *   await orbitWrite('analytics', { sql: `INSERT INTO events ...`, args: [...] });
 *
 * ─── ADDING A NEW DATABASE ───────────────────────────────────────────────────
 *
 * On the server side, add it to databases.js and .env.
 * On the Electron side, just pass the new db key string — no changes here needed.
 */

const MIDDLEWARE_URL = 'https://api.yourdomain.com'; // ← change to your subdomain

// ─── Wire this up to your Supabase session ────────────────────────────────────
// The middleware verifies this JWT on every request.
// In Orbit, the token is the access_token from the Supabase login response.
// Adjust the line below to wherever your app stores it after login.
function getSupabaseToken() {
  // Example:
  //   return global.supabaseSession?.access_token;
  // or:
  //   return store.get('session')?.access_token;
  //
  // Replace the line below with the real accessor:
  throw new Error('orbitWriteClient: getSupabaseToken() is not wired up yet.');
}

// ─── Internal fetch helper ────────────────────────────────────────────────────
async function _post(path, body) {
  const response = await fetch(`${MIDDLEWARE_URL}${path}`, {
    method:  'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${getSupabaseToken()}`,
    },
    body: JSON.stringify(body),
  });

  // fire-and-forget accepted
  if (body.fireAndForget && response.status === 202) {
    return { status: 'queued' };
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(
      `Orbit middleware error on ${path} (HTTP ${response.status}): ${err.error || JSON.stringify(err)}`
    );
  }

  return response.json();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Sends a single write to the middleware.
 *
 * @param {string} db                        - Database key (e.g. "main"). Must match databases.js.
 * @param {{ sql: string, args: Array }} query
 * @param {{ fireAndForget?: boolean }} opts
 * @returns {Promise<{ rowsAffected: number, lastInsertRowid: string|null }|{ status: 'queued' }>}
 */
async function orbitWrite(db, query, opts = {}) {
  return _post('/write', {
    db,
    sql:           query.sql,
    args:          query.args,
    fireAndForget: opts.fireAndForget ?? false,
  });
}

/**
 * Sends a batch of writes as a single Turso transaction.
 * Use this wherever the app currently calls turso.batch().
 *
 * @param {string} db
 * @param {Array<{ sql: string, args: Array }>} queries
 * @param {{ fireAndForget?: boolean }} opts
 * @returns {Promise<{ count: number, rowsAffected: number }|{ status: 'queued' }>}
 */
async function orbitBatch(db, queries, opts = {}) {
  return _post('/batch', {
    db,
    queries,
    fireAndForget: opts.fireAndForget ?? false,
  });
}

module.exports = { orbitWrite, orbitBatch };
