import { supabase } from '../supabaseClient';
import { CustomAuth } from './CustomAuth';

// A singleton module to cache the deeply verified user ID
// Specifically to be used by the Resource Library so we don't query 
// the Supabase API multiple times on mount, or rely on stale local storage.

let _cachedUserId = null;
let _cachedUserEmail = null;
let _currentSessionId = crypto.randomUUID(); // Unique ID for this specific app session

export function setResolvedUserId(user) {
  if (!user) return;
  if (_cachedUserEmail && _cachedUserEmail !== user.email) {
    _currentSessionId = crypto.randomUUID();
  }
  _cachedUserId = user.id;
  _cachedUserEmail = user.email;
}

/**
 * Returns the verified user.id by calling supabase.auth.getUser(),
 * which skips relying purely on local storage. Once authenticated,
 * it caches the ID module-wide so it can be re-used safely by 
 * child components and observers without redundant API hits.
 */
export async function getResolvedUserId() {
  if (_cachedUserId) {
    return _cachedUserId;
  }

  const { data: { session }, error } = await CustomAuth.getSession();
  const user = session?.user;
  if (error || !user) throw new Error('User not authenticated');

  // If the account changed, bust the cache
  if (_cachedUserEmail && _cachedUserEmail !== user.email) {
    _cachedUserId = null;
    _currentSessionId = crypto.randomUUID(); // New session id for new account
  }

  _cachedUserId = user.id;
  _cachedUserEmail = user.email;
  
  return _cachedUserId;
}

export function getSessionId() {
  return _currentSessionId;
}

// Global auth listener to clean up cache on sign out or account swap
CustomAuth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
    _cachedUserId = null;
    _cachedUserEmail = null;
    _currentSessionId = crypto.randomUUID();
  }
});
