/**
 * orbit-token-minter — Cloudflare Worker
 *
 * Verifies the Supabase JWT (ES256 via Web Crypto, no npm deps),
 * then mints 24-hr read-write Turso tokens for all 5 databases in parallel.
 *
 * ── Required Worker secrets ────────────────────────────────────────────────
 *
 *  SUPABASE_JWK_JSON   — Public JWK from Supabase Dashboard → Settings →
 *                        API → JWT Settings. Paste the full JSON (the
 *                        { "keys": [...] } wrapper is fine).
 *
 *  TURSO_ACCOUNT_1 through TURSO_ACCOUNT_5 — one per Turso account, in the
 *  format:   orgslug:apitoken
 *  Example:  tijil-account1:eyJhbGci...
 *
 *  The org slug is your Turso username (visible in the dashboard URL).
 *  The API token comes from: `turso auth token`  OR
 *    Turso Dashboard → top-right avatar → Settings → API Tokens → Create
 *  ⚠️ This is NOT the database connection JWT — it's the management API token.
 *
 *  Mapping (must match this order):
 *    TURSO_ACCOUNT_1 → thumbnails  (orbit-resource-thumbnails-storage-tijil-das)
 *    TURSO_ACCOUNT_2 → main        (orbit-search-users-tijil-das-2)
 *    TURSO_ACCOUNT_3 → feed        (orbit-resource-userfeedhandler-tijil-das-3)
 *    TURSO_ACCOUNT_4 → sf          (orbit-resource-sharingfollowers-tijil-das-4)
 *    TURSO_ACCOUNT_5 → devices     (orbit-devices-tijil-das-5)
 *
 * ── Response shape ─────────────────────────────────────────────────────────
 *  Flat JSON matching tokenManager.cjs DB_KEYS exactly:
 *  { devices, feed, sf, thumbnails, main }
 */

// ── Helpers ───────────────────────────────────────────────────────────────────

function base64UrlDecode(str) {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded  = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

// ── JWT Verification (ES256 via Web Crypto — no npm needed) ──────────────────

async function verifySupabaseJWT(jwt, jwkJson) {
  const parts = jwt.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT: expected 3 parts');
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
  if (header.alg !== 'ES256') {
    throw new Error(`Unsupported algorithm: ${header.alg} (expected ES256)`);
  }

  // Accept both bare JWK and JWKS { keys: [...] } wrapper
  let jwk;
  try {
    const parsed = typeof jwkJson === 'string' ? JSON.parse(jwkJson) : jwkJson;
    jwk = Array.isArray(parsed.keys) ? parsed.keys[0] : parsed;
    if (!jwk?.kty) throw new Error('No valid key found');
  } catch (e) {
    throw new Error(`SUPABASE_JWK_JSON invalid: ${e.message}`);
  }

  const publicKey = await crypto.subtle.importKey(
    'jwk', jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, ['verify']
  );

  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    publicKey,
    base64UrlDecode(sigB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  if (!valid) throw new Error('JWT signature verification failed');

  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) {
    throw new Error(`JWT expired ${now - payload.exp}s ago`);
  }
  return payload;
}

// ── DB list — key names must match tokenManager.cjs DB_KEYS exactly ──────────
// accountKey = which TURSO_ACCOUNT_N secret to use for this database

// Turso URL format: {dbName}-{orgSlug}.region.turso.io
// The Platform API only takes the dbName part — no org slug suffix.
const DATABASES = [
  { key: 'thumbnails', dbName: 'orbit-resource-thumbnails-storage', accountKey: 'TURSO_ACCOUNT_1' },
  { key: 'main',       dbName: 'orbit-search-users',                accountKey: 'TURSO_ACCOUNT_2' },
  { key: 'feed',       dbName: 'orbit-resource-userfeedhandler',    accountKey: 'TURSO_ACCOUNT_3' },
  { key: 'sf',         dbName: 'orbit-resource-sharingfollowers',   accountKey: 'TURSO_ACCOUNT_4' },
  { key: 'devices',    dbName: 'orbit-devices',                     accountKey: 'TURSO_ACCOUNT_5' },
];

// ── Main Handler ──────────────────────────────────────────────────────────────

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    // Extract JWT
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response('Unauthorized: missing Bearer token', { status: 401 });
    }

    // Verify Supabase JWT
    if (!env.SUPABASE_JWK_JSON) {
      return new Response('Misconfigured: SUPABASE_JWK_JSON not set', { status: 500 });
    }
    try {
      await verifySupabaseJWT(authHeader.slice(7), env.SUPABASE_JWK_JSON);
    } catch (err) {
      return new Response(`JWT verification failed: ${err.message}`, { status: 401 });
    }

    // Mint tokens for all 5 DBs in parallel — each on its own Turso account
    try {
      const entries = await Promise.all(
        DATABASES.map(async ({ key, dbName, accountKey }) => {
          const accountSecret = env[accountKey];
          if (!accountSecret) {
            throw new Error(`${accountKey} is not set in Worker secrets`);
          }

          // Format: "orgslug:apitoken"
          const colonIdx = accountSecret.indexOf(':');
          if (colonIdx === -1) {
            throw new Error(`${accountKey} must be in format "orgslug:apitoken"`);
          }
          const orgSlug   = accountSecret.slice(0, colonIdx).trim();
          const apiToken  = accountSecret.slice(colonIdx + 1).trim();

          const url = `https://api.turso.tech/v1/organizations/${orgSlug}/databases/${dbName}/auth/tokens?expiration=24h&authorization=full-access`;

          const res = await fetch(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiToken}` },
          });

          if (!res.ok) {
            const body = await res.text();
            throw new Error(`Turso ${res.status} for "${key}" [${orgSlug}/${dbName}]: ${body}`);
          }

          const data = await res.json();
          if (!data.jwt) throw new Error(`Turso returned no jwt for "${key}"`);

          return [key, data.jwt];
        })
      );

      // { devices: "eyJ...", feed: "eyJ...", sf: "...", thumbnails: "...", main: "..." }
      return new Response(JSON.stringify(Object.fromEntries(entries)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    } catch (err) {
      return new Response(`Token minting failed: ${err.message}`, { status: 500 });
    }
  },
};
