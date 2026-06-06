'use strict';

/**
 * turso.js
 *
 * Manages persistent singleton LibSQL clients — one per configured database.
 *
 * Clients are created lazily on first use. The tokenRotator calls rebuildClient()
 * to atomically swap to a new token mid-flight without dropping any requests.
 *
 * Rotation-safe design:
 *   - _clients is a plain Map: key → client instance
 *   - rebuildClient() replaces the value in the Map, then closes the old client
 *     AFTER a 5-second grace period (enough for any in-flight request to finish)
 *   - getClient() always reads the current Map value, so the next request after
 *     a swap automatically uses the new client — no locking needed
 */

const { createClient }          = require('@libsql/client');
const { DATABASES }             = require('./databases');
const { setRebuildClientFn }    = require('./tokenRotator');

// Map of dbKey → live LibSQL client instance
const _clients = new Map();

/**
 * Returns the singleton client for a given database key.
 * Creates it on first call, reuses it on all subsequent calls.
 *
 * @param {string} dbKey
 * @returns {import('@libsql/client').Client}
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
 * Atomically swaps the client for a given dbKey to use a new token.
 * Called by tokenRotator after a new Turso token is created.
 *
 * The old client is kept alive for 5 seconds to let in-flight requests
 * complete, then closed. New requests immediately use the new client.
 *
 * @param {string} dbKey
 * @param {string} newToken
 */
function rebuildClient(dbKey, newToken) {
  const config = DATABASES[dbKey];
  if (!config) throw new Error(`rebuildClient: unknown dbKey "${dbKey}"`);

  const url = process.env[config.urlEnv];
  if (!url) throw new Error(`rebuildClient: missing URL env var for "${dbKey}"`);

  const oldClient = _clients.get(dbKey) || null;

  // Install the new client immediately — all requests from this point use it
  const newClient = createClient({ url, authToken: newToken });
  _clients.set(dbKey, newClient);

  // Update the env var in memory so any subsequent getClient() call (e.g. after
  // a PM2 graceful restart during the rotation window) uses the right token.
  process.env[config.tokenEnv] = newToken;

  // Gracefully close the old client after 5 seconds
  if (oldClient) {
    setTimeout(() => {
      oldClient.close().catch(() => {}); // ignore errors on close
    }, 5_000);
  }
}

/**
 * Closes all open clients. Called during graceful shutdown.
 */
async function closeAllClients() {
  for (const [key, client] of _clients.entries()) {
    await client.close().catch(() => {});
    _clients.delete(key);
  }
}

/**
 * Validates all configured databases have their env vars present.
 * Called once at startup — fails fast with a clear message.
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

// Wire the rebuild function into the rotator (avoids circular dependency)
setRebuildClientFn(rebuildClient);

module.exports = { getClient, rebuildClient, closeAllClients, validateEnvAtStartup };
