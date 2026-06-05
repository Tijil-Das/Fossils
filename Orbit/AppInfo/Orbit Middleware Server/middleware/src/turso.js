'use strict';

/**
 * turso.js
 *
 * Manages persistent singleton LibSQL clients — one per configured database.
 *
 * Clients are created lazily on first use and reused for all subsequent
 * requests. This eliminates the ~20-40ms connection overhead that the Electron
 * app currently pays on every write (it creates and closes a client per op).
 *
 * If a connection drops (network blip), @libsql/client reconnects automatically
 * on the next execute() call — no manual reconnect logic needed.
 */

const { createClient } = require('@libsql/client');
const { DATABASES } = require('./databases');

// Map of dbKey → live LibSQL client instance
const _clients = new Map();

/**
 * Returns the singleton client for a given database key.
 * Creates it on first call, reuses it on all subsequent calls.
 *
 * @param {string} dbKey - Must match a key in databases.js (e.g. "main")
 * @returns {import('@libsql/client').Client}
 * @throws {Error} if dbKey is unknown or env vars are missing
 */
function getClient(dbKey) {
  if (_clients.has(dbKey)) {
    return _clients.get(dbKey);
  }

  const config = DATABASES[dbKey];
  if (!config) {
    throw new Error(`Unknown database key: "${dbKey}". Add it to databases.js.`);
  }

  const url   = process.env[config.urlEnv];
  const token = process.env[config.tokenEnv];

  if (!url || !token) {
    throw new Error(
      `Missing env vars for database "${dbKey}": ` +
      `${config.urlEnv}=${url ? 'set' : 'MISSING'}, ` +
      `${config.tokenEnv}=${token ? 'set' : 'MISSING'}`
    );
  }

  const client = createClient({ url, authToken: token });
  _clients.set(dbKey, client);
  return client;
}

/**
 * Closes all open clients. Called during graceful shutdown.
 */
async function closeAllClients() {
  for (const [key, client] of _clients.entries()) {
    await client.close().catch(() => {}); // ignore close errors on shutdown
    _clients.delete(key);
  }
}

/**
 * Validates all configured databases have their env vars present.
 * Called once at startup — fails fast before any request arrives.
 */
function validateEnvAtStartup() {
  const missing = [];
  for (const [key, config] of Object.entries(DATABASES)) {
    if (!process.env[config.urlEnv])   missing.push(`${config.urlEnv} (for db: ${key})`);
    if (!process.env[config.tokenEnv]) missing.push(`${config.tokenEnv} (for db: ${key})`);
  }
  if (missing.length > 0) {
    console.error('FATAL: Missing environment variables:\n  ' + missing.join('\n  '));
    process.exit(1);
  }
}

module.exports = { getClient, closeAllClients, validateEnvAtStartup };
