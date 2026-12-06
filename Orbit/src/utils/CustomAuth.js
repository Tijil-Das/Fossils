/**
 * CustomAuth.js
 *
 * Orbit's sovereign session manager. Replaces all supabase.auth.* calls.
 *
 * Session shape stored in memory + localStorage:
 * {
 *   access_token: string,    // The JWT signed by our CF Worker (Supabase-compatible)
 *   user: {
 *     id:            string, // Deterministic UUID from CF Worker
 *     email:         string,
 *     user_metadata: { sub: string, full_name: string }
 *   },
 *   expiresAt: number        // Date.now() + 86400_000 (1 day, locally refreshable)
 * }
 *
 * The shape intentionally mirrors the Supabase session object so all existing
 * call sites (session.user.id, session.user.email, session.access_token, etc.)
 * continue to work without modification.
 */

const SESSION_KEY = 'orbit_custom_session';

// ── In-memory singleton ───────────────────────────────────────────────────────
let _session = null;

// ── Auth-change listeners ─────────────────────────────────────────────────────
const _listeners = new Set();

function _notify(event, session) {
  for (const cb of _listeners) {
    try { cb(event, session); } catch (_) {}
  }
  // Also dispatch a DOM event so App.jsx can listen as a fallback
  try {
    window.dispatchEvent(new CustomEvent('orbit-auth-changed', { detail: { event, session } }));
  } catch (_) {}
}

// ── Persist + restore ─────────────────────────────────────────────────────────
function _persist(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (_) {}
}

function _clear() {
  _session = null;
  try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
}

// ── Boot-time restore ────────────────────────────────────────────────────────────────────────
function _restore() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.access_token) {
      // Always restore — the main process silentRefresh handles actual expiry.
      // The renderer will receive orbit:session-refreshed if the JWT was renewed
      // on boot, which will patch access_token + expiresAt transparently.
      _session = parsed;
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (_) {}
}

// Restore on module load (app start)
_restore();

// ── Silent session refresh listener ───────────────────────────────────────────────────
// The main process fires orbit:session-refreshed after a local JWT re-sign.
// We update the in-memory session and localStorage transparently — no sign-out,
// no login screen, completely invisible to the user.
try {
  if (window.electron?.on) {
    window.electron.on('orbit:session-refreshed', ({ access_token, expiresAt }) => {
      if (!_session) return; // no session to update — ignore
      _session.access_token = access_token;
      _session.expiresAt    = expiresAt;
      _persist(_session);
      // Fire TOKEN_REFRESHED so any listeners can re-initialize their Supabase clients
      _notify('TOKEN_REFRESHED', _session);
    });
  }
} catch (_) {}

// ── Public API ────────────────────────────────────────────────────────────────
export const CustomAuth = {

  /**
   * isExpired()
   * Returns true if the stored session's local expiresAt has passed.
   * Note: the main process silentRefresh will have already renewed the JWT
   * before this can be called during normal use. This is a safety net only.
   */
  isExpired() {
    if (!_session) return true;
    return _session.expiresAt <= Date.now();
  },

  /**
   * getSession()
   * Replaces supabase.auth.getSession()
   * Returns { data: { session }, error }
   *
   * Returns the session as long as it exists in memory, even if expiresAt has
   * passed — the main process silentRefresh will push a TOKEN_REFRESHED event
   * which will update access_token transparently before any real Supabase call.
   * Only clears + fires SIGNED_OUT if there's genuinely no session at all.
   */
  async getSession() {
    if (_session) {
      return { data: { session: _session }, error: null };
    }
    return { data: { session: null }, error: null };
  },

  /**
   * getValidSession()
   * Convenience wrapper used before every supabase.setAuth(jwt) call.
   *
   * Returns the live session object directly (not wrapped), or null.
   * Callers can then do:
   *
   *   const session = await CustomAuth.getValidSession();
   *   if (!session) { show login / return; }
   *   const db = supabase.setAuth(session.access_token);
   */
  async getValidSession() {
    const { data: { session } } = await this.getSession();
    return session ?? null;
  },

  /**
   * signInWithGoogle()
   * Replaces supabase.auth.signInWithOAuth({ provider: 'google' })
   *
   * Triggers the full OAuth flow in Electron's main process and stores
   * the resulting session. Resolves with { data, error }.
   */
  async signInWithGoogle() {
    try {
      const result = await window.electron.invoke('orbit:google-login');

      if (!result.success) {
        if (result.cancelled) {
          return { data: null, error: new Error('Login cancelled') };
        }
        return { data: null, error: new Error(result.error || 'Login failed') };
      }

      const { jwt, email, name, expiresAt } = result.session;

      // Build the Supabase-compatible session object from CF Worker data
      // The CF Worker encodes { sub: uuid, email, user_metadata: { sub: gaiaId, full_name } }
      // inside the JWT. We decode the payload to extract the user ID.
      let userId = null;
      let gaiaId = null;
      let fullName = name || email.split('@')[0];

      try {
        const payloadB64 = jwt.split('.')[1];
        const payloadJson = atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/'));
        const payload = JSON.parse(payloadJson);
        userId  = payload.sub || null;
        gaiaId  = payload.user_metadata?.sub || payload.user_metadata?.provider_id || null;
        fullName = payload.user_metadata?.full_name || payload.user_metadata?.name || fullName;
      } catch (e) {
        console.warn('[CustomAuth] Could not decode JWT payload:', e);
      }

      const session = {
        access_token: jwt,
        expiresAt: expiresAt || Date.now() + 86400_000, // 1 day
        user: {
          id:    userId,
          email,
          user_metadata: {
            sub:       gaiaId,
            full_name: fullName,
            name:      fullName,
          },
        },
      };

      _session = session;
      _persist(session);
      _notify('SIGNED_IN', session);

      return { data: { session }, error: null };
    } catch (err) {
      console.error('[CustomAuth] signInWithGoogle error:', err);
      return { data: null, error: err };
    }
  },

  /**
   * signOut()
   * Replaces supabase.auth.signOut()
   */
  async signOut() {
    _clear();
    _notify('SIGNED_OUT', null);
    return { error: null };
  },

  /**
   * cancelLogin()
   * Cancels an in-flight OAuth attempt in the Electron main process.
   */
  async cancelLogin() {
    try {
      await window.electron.invoke('orbit:cancel-login');
    } catch (_) {}
    return { error: null };
  },

  /**
   * onAuthStateChange(callback)
   * Replaces supabase.auth.onAuthStateChange()
   * Callback signature: (event: string, session: object|null) => void
   * Returns { data: { subscription: { unsubscribe } } }
   */
  onAuthStateChange(callback) {
    _listeners.add(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => _listeners.delete(callback),
        },
      },
    };
  },
};
