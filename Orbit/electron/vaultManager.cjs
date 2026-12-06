'use strict';

/**
 * vaultManager.cjs
 *
 * Central token access layer for the entire Electron main process.
 * All credential reads MUST go through this module.
 *
 * Internally uses:
 *   orbitAuth.cjs  → getTokens(), refreshTokens()
 *   tokenManager   → waitForToken(), getDecryptedToken()
 *
 * Rules enforced here:
 *   - Vault reference (tokens object) is zeroed immediately after extraction
 *   - No getter ever returns the full token object — only the specific field
 *   - If vault returns null → refreshTokens() is called → null returned to caller
 */

const { getTokens, refreshTokens, rehydrateFromWorker, silentRefresh } = require('./orbitAuth.cjs');
const { WARMUP_DEBOUNCE_MS } = require('./values.cjs');

// ── Internal state ────────────────────────────────────────────────────────────
let _lastWarmup    = 0;       // timestamp of last warmup() call
let _cacheValid    = true;    // set false by invalidateCache() to force disk reload

/**
 * _read(extractor)
 * Loads the vault once, runs extractor(tokens) to pull one value,
 * zeros the reference, then returns the value.
 * Calls refreshTokens() and returns null if the vault is empty or decryption fails.
 *
 * @param {(tokens: object) => any} extractor
 * @returns {any | null}
 */
function _read(extractor) {
    let tokens = null;
    try {
        tokens = getTokens();
        if (!tokens) {
            refreshTokens();
            return null;
        }
        const value = extractor(tokens);
        return value ?? null;
    } catch (e) {
        console.error('[VaultManager] Decryption error — clearing vault and requesting re-login:', e.message);
        refreshTokens();
        return null;
    } finally {
        tokens = null; // zero vault reference — always runs regardless of throw
    }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * getSupabaseAnonKey()
 * @returns {string | null}
 */
function getSupabaseAnonKey() {
    return _read(t => t.supabase_anon_key);
}

/**
 * getSupabaseUrl()
 * @returns {string | null}
 */
function getSupabaseUrl() {
    return _read(t => t.supabase_url);
}

/**
 * getTursoConfig(dbName)
 * Returns the { url, token } pair for the requested Turso database.
 *
 * @param {'users'|'devices'|'thumbnails'|'feed'|'followers'|'dp'} dbName
 * @returns {{ url: string, token: string } | null}
 */
function getTursoConfig(dbName) {
    const KEY_MAP = {
        users:      'turso_users',
        devices:    'turso_devices',
        thumbnails: 'turso_thumbnails',
        feed:       'turso_feed',
        followers:  'turso_followers',
        dp:         'turso_dp',
    };
    const key = KEY_MAP[dbName];
    if (!key) {
        console.error(`[VaultManager] Unknown dbName: "${dbName}". Valid: users|devices|thumbnails|feed|followers|dp`);
        return null;
    }
    return _read(t => {
        const entry = t[key];
        if (!entry?.url) return null;
        return { url: entry.url, token: entry.token || '' };
    });
}

/**
 * getNostr()
 * @returns {{ privateKeyHex: string, publicKeyHex: string, salt: string } | null}
 */
function getNostr() {
    return _read(t => {
        if (!t.nostr?.privateKeyHex) return null;
        return {
            privateKeyHex: t.nostr.privateKeyHex,
            publicKeyHex:  t.nostr.publicKeyHex  || '',
            salt:          t.salt                 || '',
        };
    });
}

/**
 * getNostrSalt()
 * Reads the nostr_salt directly from the vault, independent of whether
 * nostr keys are present. Used for peer public-key derivation.
 * @returns {string | null}
 */
function getNostrSalt() {
    return _read(t => t.salt || null);
}

/**
 * getJWT()
 * @returns {string | null}
 */
function getJWT() {
    return _read(t => t.jwt || null);
}

/**
 * isSessionValid()
 * Returns true if a JWT exists in the vault and has not passed its expiresAt.
 * @returns {boolean}
 */
function isSessionValid() {
    let tokens = getTokens();
    if (!tokens?.jwt) { tokens = null; return false; }
    const valid = tokens.expiresAt ? tokens.expiresAt > Date.now() : true;
    tokens = null;
    return valid;
}

/**
 * warmup()
 * Called once from main.cjs before any window opens.
 * Validates the stored session. If expired, silently re-signs the JWT locally
 * (zero CF Worker calls). Only falls through to refreshTokens() (re-login) if
 * silentRefresh itself throws (e.g. supabase_jwt_secret missing from vault).
 * Debounced to 60s — safe to call from multiple IPC handlers on boot.
 * Non-fatal — app boots even if no session exists (user must sign in).
 */
function warmup() {
    const now = Date.now();
    if (now - _lastWarmup < WARMUP_DEBOUNCE_MS) {
        console.log('[VaultManager] warmup() skipped — ran less than 60s ago.');
        return;
    }
    _lastWarmup = now;

    let tokens = null;
    try {
        tokens = getTokens();
        if (!tokens) {
            console.log('[VaultManager] No stored session on boot — user will need to sign in.');
            return;
        }
        const expired = tokens.expiresAt && tokens.expiresAt <= Date.now();
        if (expired) {
            console.log('[VaultManager] Session expired on boot — attempting silent local refresh...');
            // silentRefresh is async; fire-and-forget from warmup.
            // On failure it will call refreshTokens() internally.
            silentRefresh().catch((err) => {
                console.error('[VaultManager] silentRefresh failed — forcing re-login:', err.message);
                refreshTokens();
            });
        } else {
            console.log('[VaultManager] Stored session validated on boot.');
        }
    } catch (e) {
        console.error('[VaultManager] warmup() error:', e.message);
        refreshTokens();
    } finally {
        tokens = null;
    }
}

/**
 * invalidateCache()
 * Called by orbitAuth.cjs (via resetReloginFlag) after a successful re-login.
 * Forces the next _read() call to reload fresh tokens from disk.
 * (Currently _read() always reads from disk via getTokens(), but this hook
 *  is here for future in-memory caching without breaking the API contract.)
 */
function invalidateCache() {
    _cacheValid = false;
    // Reset immediately so the next _read() picks up fresh tokens
    setImmediate(() => { _cacheValid = true; });
    console.log('[VaultManager] Cache invalidated — next read will reload from disk.');
}

/**
 * withCredentialRetry(fn)
 *
 * Wraps any async function that uses vault credentials.
 * If fn() throws OR returns a value with a truthy .credentialError flag,
 * we attempt ONE silent rehydration from the CF Worker (new Turso tokens,
 * Supabase key, etc.) and retry fn() with the fresh vault.
 * Only if that also fails do we fall through to full re-login.
 *
 * Usage in main.cjs IPC handlers:
 *
 *   const result = await withCredentialRetry(async () => {
 *     const cfg = getTursoConfig('users');         // reads from vault
 *     const client = createClient(cfg);
 *     return await client.execute('SELECT ...');
 *   });
 *
 * If fn() wants to signal a credential error without throwing, it can return
 *   { credentialError: true, ...otherFields }
 * and withCredentialRetry will treat it identically to a thrown 401.
 *
 * @param {() => Promise<any>} fn  — the operation to run (and retry once)
 * @returns {Promise<any>}
 */
let _rehydrating = false; // prevent concurrent rehydration storms

async function withCredentialRetry(fn) {
    // ── First attempt ────────────────────────────────────────────────────────
    let result;
    try {
        result = await fn();
        if (!result?.credentialError) return result;
        console.warn('[VaultManager] withCredentialRetry: fn() returned credentialError on first attempt.');
    } catch (firstErr) {
        console.warn('[VaultManager] withCredentialRetry: fn() threw on first attempt:', firstErr.message);
    }

    // ── One silent rehydration attempt ───────────────────────────────────────
    if (_rehydrating) {
        // Another concurrent call is already rehydrating — just fail fast
        // to avoid hammering the CF Worker with duplicate requests.
        console.warn('[VaultManager] withCredentialRetry: rehydration already in progress, failing fast.');
        refreshTokens();
        return null;
    }

    _rehydrating = true;
    try {
        console.log('[VaultManager] withCredentialRetry: attempting silent credential rehydration...');
        await rehydrateFromWorker();
        invalidateCache();
    } catch (rehydrateErr) {
        console.error('[VaultManager] withCredentialRetry: rehydration failed:', rehydrateErr.message);
        // Rehydration failed (e.g. refresh token revoked) — force full re-login
        refreshTokens();
        _rehydrating = false;
        return null;
    } finally {
        _rehydrating = false;
    }

    // ── Retry fn() with freshly rehydrated credentials ────────────────────
    try {
        const retryResult = await fn();
        if (!retryResult?.credentialError) {
            console.log('[VaultManager] withCredentialRetry: retry succeeded after rehydration.');
            return retryResult;
        }
        // Still failing after fresh credentials — must be a real auth problem
        console.error('[VaultManager] withCredentialRetry: retry still returned credentialError — forcing re-login.');
        refreshTokens();
        return null;
    } catch (retryErr) {
        console.error('[VaultManager] withCredentialRetry: retry threw after rehydration:', retryErr.message);
        refreshTokens();
        return null;
    }
}

module.exports = {
    getSupabaseAnonKey,
    getSupabaseUrl,
    getTursoConfig,
    getNostr,
    getNostrSalt,
    getJWT,
    isSessionValid,
    warmup,
    invalidateCache,
    withCredentialRetry,
};
