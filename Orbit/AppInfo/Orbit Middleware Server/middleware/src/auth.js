'use strict';

/**
 * auth.js
 *
 * Verifies Supabase JWTs using the project's JWT secret.
 * Supabase signs tokens with HS256 using the "JWT Secret" found in:
 *   Supabase Dashboard → Project Settings → API → JWT Secret
 *
 * We verify manually (no heavy library) using Node's built-in crypto.
 * This keeps the dependency footprint minimal and startup fast.
 */

const crypto = require('crypto');

const JWT_SECRET = process.env.SUPABASE_JWT_SECRET;

if (!JWT_SECRET) {
  console.error('FATAL: SUPABASE_JWT_SECRET is not set in environment');
  process.exit(1);
}

const secretBuffer = Buffer.from(JWT_SECRET, 'utf8');

/**
 * Verifies a Supabase JWT (HS256).
 * Returns the decoded payload if valid, or null if invalid/expired.
 *
 * @param {string} token - Raw JWT string (without "Bearer " prefix)
 * @returns {object|null}
 */
function verifyToken(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = parts;

    // Recompute expected signature
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', secretBuffer)
      .update(signingInput)
      .digest('base64url');

    // Constant-time comparison to prevent timing attacks
    if (!crypto.timingSafeEqual(
      Buffer.from(expectedSig),
      Buffer.from(sigB64)
    )) {
      return null;
    }

    // Decode payload
    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    );

    // Check expiry
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) return null;

    // Must have a subject (user UUID)
    if (!payload.sub) return null;

    return payload;
  } catch {
    return null;
  }
}

module.exports = { verifyToken };
