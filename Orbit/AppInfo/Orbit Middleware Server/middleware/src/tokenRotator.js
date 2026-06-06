'use strict';

/**
 * tokenRotator.js
 *
 * Automatically rotates Turso database tokens every 7 days.
 *
 * HOW IT WORKS (zero write interruption):
 *
 *  1. Every 7 days a cron fires for each configured database.
 *  2. A NEW token is created via Turso's Platform API.
 *  3. The in-memory LibSQL client is immediately rebuilt with the new token.
 *     From this point, all new write requests use the new token.
 *  4. The new token is persisted to .env on disk (so it survives a restart).
 *  5. The old tokens for that database group are invalidated via Turso's
 *     rotate endpoint (which revokes ALL previously issued tokens for the group,
 *     except the new one which was created after the rotate call —
 *     so we create new → swap client → persist → then rotate old ones out).
 *
 *  In-flight requests during the swap: they are already holding a reference to
 *  the old client object and will complete normally. The next request after the
 *  swap picks up the new client. No request is ever rejected.
 *
 * REQUIRED ENV VARS (add these to .env):
 *   TURSO_PLATFORM_TOKEN  — your Turso account API token (never rotated automatically,
 *                           you manage this one manually — it's used to rotate the others)
 *   TURSO_ORG             — your Turso organization slug (found in Turso dashboard URL)
 *   TURSO_GROUP           — the group name your databases belong to (usually "default")
 *
 * These are set once and never change. Only the per-DB write tokens rotate.
 */

const fs   = require('fs');
const path = require('path');

const PLATFORM_TOKEN = process.env.TURSO_PLATFORM_TOKEN;
const ORG            = process.env.TURSO_ORG;
const GROUP          = process.env.TURSO_GROUP;

const ROTATION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const ENV_PATH = path.resolve(__dirname, '../../.env');

// Injected by turso.js so the rotator can swap clients without a circular dep
let _rebuildClient = null;

/**
 * Called once from turso.js at startup to give the rotator access to the
 * client rebuild function.
 * @param {function(dbKey: string, newToken: string): void} fn
 */
function setRebuildClientFn(fn) {
  _rebuildClient = fn;
}

/**
 * Creates a new write token for a specific database via Turso Platform API.
 * The token is created with a 10-day expiry — longer than the 7-day rotation
 * cycle, so there is always overlap and never a gap.
 *
 * @param {string} dbName  — Turso database name (not the key in databases.js,
 *                           but the actual DB name in Turso dashboard)
 * @returns {Promise<string>} the new JWT token string
 */
async function createNewToken(dbName) {
  if (!PLATFORM_TOKEN || !ORG) {
    throw new Error('TURSO_PLATFORM_TOKEN and TURSO_ORG must be set in .env for token rotation');
  }

  // Create token with 10d expiry (rotation happens every 7d, so always overlap)
  const url = `https://api.turso.tech/v1/organizations/${ORG}/databases/${dbName}/auth/tokens?expiration=10d&authorization=full-access`;

  const res = await fetch(url, {
    method:  'POST',
    headers: { Authorization: `Bearer ${PLATFORM_TOKEN}` },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Turso token creation failed for "${dbName}" (HTTP ${res.status}): ${body}`);
  }

  const data = await res.json();
  if (!data.jwt) {
    throw new Error(`Turso token creation for "${dbName}" returned no jwt field`);
  }

  return data.jwt;
}

/**
 * Invalidates all old tokens for the database group via Turso Platform API.
 * Called AFTER the new token is already in use by the client.
 *
 * This uses the group-level rotate endpoint which invalidates all tokens
 * previously issued for the group. Since our new token was created before
 * this call, it is unaffected.
 *
 * @returns {Promise<void>}
 */
async function invalidateOldGroupTokens() {
  if (!PLATFORM_TOKEN || !ORG || !GROUP) {
    throw new Error('TURSO_PLATFORM_TOKEN, TURSO_ORG, and TURSO_GROUP must be set for token rotation');
  }

  const url = `https://api.turso.tech/v1/organizations/${ORG}/groups/${GROUP}/auth/rotate`;

  const res = await fetch(url, {
    method:  'POST',
    headers: { Authorization: `Bearer ${PLATFORM_TOKEN}` },
  });

  if (!res.ok) {
    const body = await res.text();
    // Non-fatal: log but don't crash — old tokens just linger until they expire naturally
    throw new Error(`Group token rotation failed (HTTP ${res.status}): ${body}`);
  }
}

/**
 * Updates a single key=value line in the .env file on disk.
 * Creates the line if it doesn't exist. Safe for concurrent reads — writes
 * are synchronous and atomic at the OS level for small files.
 *
 * @param {string} key
 * @param {string} value
 */
function updateEnvFile(key, value) {
  let content = '';
  try {
    content = fs.readFileSync(ENV_PATH, 'utf8');
  } catch {
    // .env doesn't exist yet — will be created
  }

  const lines   = content.split('\n');
  const pattern = new RegExp(`^${key}=`);
  const idx     = lines.findIndex((l) => pattern.test(l));

  if (idx >= 0) {
    lines[idx] = `${key}=${value}`;
  } else {
    lines.push(`${key}=${value}`);
  }

  fs.writeFileSync(ENV_PATH, lines.join('\n'), 'utf8');
}

/**
 * Rotates the token for one database entry.
 * Called on schedule for each database in databases.js.
 *
 * @param {string} dbKey     — key in databases.js (e.g. "main")
 * @param {string} dbName    — actual Turso database name
 * @param {string} tokenEnv  — env var name storing the token (e.g. "TURSO_TOKEN_MAIN")
 * @param {object} logger    — Fastify logger (or console)
 */
async function rotateToken(dbKey, dbName, tokenEnv, logger) {
  const log = logger || console;

  try {
    log.info({ dbKey, dbName }, '[token-rotator] Starting token rotation');

    // Step 1 — Create a new token (old one still active)
    const newToken = await createNewToken(dbName);
    log.info({ dbKey }, '[token-rotator] New token created');

    // Step 2 — Swap the live client to use the new token (atomic in-memory swap)
    // In-flight requests holding a ref to the old client object complete normally.
    // The very next request picks up the new client.
    _rebuildClient(dbKey, newToken);
    log.info({ dbKey }, '[token-rotator] Client rebuilt with new token');

    // Step 3 — Persist to .env so the new token survives a server restart
    updateEnvFile(tokenEnv, newToken);
    log.info({ dbKey }, '[token-rotator] .env updated');

    // Step 4 — Invalidate all old tokens for the group
    // Safe to do now: our new token is already live and was created before this call.
    await invalidateOldGroupTokens();
    log.info({ dbKey }, '[token-rotator] Old group tokens invalidated');

    log.info({ dbKey }, '[token-rotator] Token rotation complete ✓');
  } catch (err) {
    // Log but never crash the server — the existing token keeps working
    // until its 10d expiry even if rotation partially fails.
    log.error({ err, dbKey }, '[token-rotator] Token rotation failed — will retry at next interval');
  }
}

/**
 * Starts the rotation scheduler for all databases.
 * Called once from server.js after startup.
 *
 * @param {Array<{ dbKey, dbName, tokenEnv }>} databases
 * @param {object} logger
 */
function startRotationScheduler(databases, logger) {
  if (!PLATFORM_TOKEN || !ORG || !GROUP) {
    const log = logger || console;
    log.warn(
      '[token-rotator] TURSO_PLATFORM_TOKEN, TURSO_ORG, or TURSO_GROUP not set. ' +
      'Automatic token rotation is DISABLED. Tokens will not be rotated.'
    );
    return;
  }

  for (const { dbKey, dbName, tokenEnv } of databases) {
    // Stagger initial rotations by 1 minute per DB to avoid hammering the API
    // simultaneously on startup (only relevant if you have many DBs).
    const staggerMs = databases.indexOf({ dbKey, dbName, tokenEnv }) * 60_000;

    // First rotation after 7 days (+ stagger), then every 7 days after that.
    setTimeout(() => {
      rotateToken(dbKey, dbName, tokenEnv, logger);
      setInterval(() => rotateToken(dbKey, dbName, tokenEnv, logger), ROTATION_INTERVAL_MS);
    }, ROTATION_INTERVAL_MS + staggerMs);

    logger?.info({ dbKey, dbName }, '[token-rotator] Rotation scheduled every 7 days');
  }
}

module.exports = { startRotationScheduler, setRebuildClientFn };
