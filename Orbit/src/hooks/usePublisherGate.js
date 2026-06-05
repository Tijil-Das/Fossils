import { useState, useCallback } from 'react';
import { supabaseWithJwt } from '../utils/supabaseWithJwt';
import { CustomAuth } from '../utils/CustomAuth';
import { connectGoogleDriveCore } from '../utils/driveAuth';
import { useUIStore } from '../utils/uiStore';

/**
 * usePublisherGate
 *
 * Manages the sequential publisher onboarding gates:
 *   idle → checking → (drive-auth) → publisher-note → publisher-form → ready
 *
 * Gate logic:
 *  1. User must be signed in.
 *  2. Drive must be authorised (tokens in publisher_tokens table).
 *     → If not: triggers Drive OAuth flow and resets to idle.
 *       User must click Publish again after auth completes.
 *  3. users.publisher_approval must be true (boolean).
 *     → If not: shows PublisherNoteModal.
 *  4. A row must exist in publisher_profile for this user.
 *     → If not: shows PublisherDetailsForm.
 *  5. All gates passed → shows PublishModal.
 */
export function usePublisherGate() {
  const [gateState, setGateState] = useState('idle');
  // 'idle' | 'checking' | 'publisher-note' | 'publisher-form' | 'ready'

  const [authSession, setAuthSession] = useState(null);
  const [authProfile, setAuthProfile] = useState(null);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [gateError, setGateError] = useState(null);

  // ── Gate Entry Point ────────────────────────────────────────────────────────
  const triggerPublish = useCallback(async () => {
    setGateState('checking');
    setGateError(null);

    try {
      // 1. Guard: reject expired or missing session before any DB call
      const session = await CustomAuth.getValidSession();
      if (!session || CustomAuth.isExpired()) {
        setGateError('Session expired. Please sign in to your Orbit account again.');
        setGateState('idle');
        return;
      }
      setAuthSession(session);
      const uid = session.user.id;
      const db  = supabaseWithJwt(session.access_token);

      // 2. Consolidated Fetch: profile, tokens, and publisher profile
      const { data, error } = await db
        .from('users')
        .select(`
          id, name, email, publisher_approval,
          publisher_tokens!fk_publisher_tokens_users ( user_id ),
          publisher_profile!fk_publisher_profile_users ( publisher_id )
        `)
        .eq('id', uid)
        .maybeSingle();

      if (error) throw error;
      setAuthProfile(data);

      // 3. Check Drive tokens
      const hasDriveToken = data?.publisher_tokens?.length > 0;
      useUIStore.getState().setHasDriveTokens(hasDriveToken);

      if (!hasDriveToken) {
        // connectGoogleDriveCore dispatches 'orbit-drive-auth-started/finished'
        // which causes App.jsx to show the full-screen spinner.
        setGateState('idle');
        const driveSuccess = await connectGoogleDriveCore();
        if (!driveSuccess) {
          setGateError('Google Drive authorization failed or was cancelled. Please try again.');
          setGateState('idle');
          return;
        }
        // Drive auth succeeded — automatically re-run the full gate check
        // so the user doesn't have to click Publish again
        // Re-fetch to confirm tokens are now saved
        const { data: refreshed, error: refreshErr } = await db
          .from('users')
          .select(`
            id, name, email, publisher_approval,
            publisher_tokens!fk_publisher_tokens_users ( user_id ),
            publisher_profile!fk_publisher_profile_users ( publisher_id )
          `)
          .eq('id', uid)
          .maybeSingle();

        if (refreshErr) throw refreshErr;
        setAuthProfile(refreshed);

        const nowHasToken = refreshed?.publisher_tokens?.length > 0;
        useUIStore.getState().setHasDriveTokens(nowHasToken);

        if (!nowHasToken) {
          setGateError('Drive authorization completed but tokens could not be saved. Please try again.');
          setGateState('idle');
          return;
        }

        // Continue through the rest of the gate checks with refreshed data
        if (!refreshed || refreshed.publisher_approval !== true) {
          setGateState('publisher-note');
          return;
        }
        const hasPublisherProfileNow = !!refreshed?.publisher_profile;
        setGateState(hasPublisherProfileNow ? 'ready' : 'publisher-form');
        return;
      }

      // 4. Check publisher_approval
      if (!data || data.publisher_approval !== true) {
        setGateState('publisher-note');
        return;
      }

      // 5. Check publisher_profile row
      const hasPublisherProfile = !!data?.publisher_profile;

      if (!hasPublisherProfile) {
        setGateState('publisher-form');
        return;
      }

      // All gates passed!
      setGateState('ready');
    } catch (err) {
      console.error('[usePublisherGate] triggerPublish error:', err, 'url:', window.electron?.ipcRenderer?.sendSync?.('get-supabase-url'), 'message:', err?.message, 'details:', err?.details, 'hint:', err?.hint);
      setGateError(err.message || 'Something went wrong.');
      setGateState('idle');
    }
  }, []);

  // ── Approve Publisher Note ─────────────────────────────────────────────────
  const approveNote = useCallback(async () => {
    const uid = authSession?.user?.id;
    if (!uid) return;
    setIsActionLoading(true);
    setGateError(null);

    try {
      // Guard: authSession.access_token must still be valid
      const session = await CustomAuth.getValidSession();
      if (!session || CustomAuth.isExpired()) {
        setGateError('Session expired. Please sign in again.');
        return;
      }
      const db = supabaseWithJwt(session.access_token);

      const { error } = await db
        .from('users')
        .update({ publisher_approval: true })
        .eq('id', uid);

      if (error) throw error;

      setAuthProfile(prev => prev ? { ...prev, publisher_approval: true } : prev);

      const { data: pubProfile } = await db
        .from('publisher_profile')
        .select('publisher_id')
        .eq('publisher_id', uid)
        .maybeSingle();

      setGateState(pubProfile ? 'ready' : 'publisher-form');
    } catch (err) {
      console.error('[usePublisherGate] approveNote error:', err);
      setGateError(err.message || 'Failed to save approval. Please try again.');
    } finally {
      setIsActionLoading(false);
    }
  }, [authSession]);

  // ── Complete Publisher Details Form ────────────────────────────────────────
  const completeForm = useCallback(async ({ publisherName, description, region }) => {
    const uid = authSession?.user?.id;
    if (!uid) return;
    setIsActionLoading(true);
    setGateError(null);

    try {
      // Guard: authSession.access_token must still be valid
      const session = await CustomAuth.getValidSession();
      if (!session || CustomAuth.isExpired()) {
        setGateError('Session expired. Please sign in again.');
        return;
      }
      const db = supabaseWithJwt(session.access_token);

      // 1. Upsert publisher_profile
      const { error: upsertError } = await db
        .from('publisher_profile')
        .upsert(
          { publisher_id: uid, description: description || null, region: region || null },
          { onConflict: 'publisher_id' }
        );

      if (upsertError) throw upsertError;

      // 2. Update name in users if name changed
      const currentName = authProfile?.name;
      if (publisherName && publisherName.trim() !== currentName) {
        const { error: nameError } = await db
          .from('users')
          .update({ name: publisherName.trim() })
          .eq('id', uid);

        if (nameError) throw nameError;
        setAuthProfile(prev => prev ? { ...prev, name: publisherName.trim() } : prev);
      }

      setGateState('ready');
    } catch (err) {
      console.error('[usePublisherGate] completeForm error:', err);
      setGateError(err.message || 'Failed to save publisher profile. Please try again.');
    } finally {
      setIsActionLoading(false);
    }
  }, [authSession, authProfile]);

  // ── Close / Reset ──────────────────────────────────────────────────────────
  const closeGate = useCallback(() => {
    setGateState('idle');
    setGateError(null);
  }, []);

  return {
    gateState,       // current gate stage
    authSession,     // supabase session
    authProfile,     // users row
    isActionLoading, // loading flag for note/form actions
    gateError,       // error message if any
    triggerPublish,  // call on button click
    approveNote,     // call from PublisherNoteModal
    completeForm,    // call from PublisherDetailsForm
    closeGate,       // call on cancel
  };
}
