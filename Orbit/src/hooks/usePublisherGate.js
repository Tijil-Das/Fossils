import { useState, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { CustomAuth } from '../utils/CustomAuth';
import { connectGoogleDriveCore } from '../utils/driveAuth';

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
 *  3. profiles.publisher_approval must be true (boolean).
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
      if (!session) {
        setGateError('Session expired. Please sign in to your Orbit account again.');
        setGateState('idle');
        return;
      }
      setAuthSession(session);
      const uid = session.user.id;
      const db  = supabase.setAuth(session.access_token);

      // 2. Fetch full profile row (we need publisher_approval)
      const { data: profile } = await db
        .from('profiles')
        .select('id, full_name, email, publisher_approval')
        .eq('id', uid)
        .maybeSingle();
      setAuthProfile(profile);

      // 3. Check Drive tokens
      const { data: tokenData } = await db
        .from('publisher_tokens')
        .select('user_id')
        .eq('user_id', uid)
        .maybeSingle();

      if (!tokenData) {
        // Reset gate so no modal shows behind the drive auth spinner
        setGateState('idle');
        // connectGoogleDriveCore dispatches 'orbit-drive-auth-started/finished'
        // which causes App.jsx to show the full-screen spinner.
        // After it completes, the user clicks Publish again.
        connectGoogleDriveCore();
        return;
      }

      // 4. Check publisher_approval
      if (!profile || profile.publisher_approval !== true) {
        setGateState('publisher-note');
        return;
      }

      // 5. Check publisher_profile row
      const { data: pubProfile } = await db
        .from('publisher_profile')
        .select('publisher_id')
        .eq('publisher_id', uid)
        .maybeSingle();

      if (!pubProfile) {
        setGateState('publisher-form');
        return;
      }

      // All gates passed!
      setGateState('ready');
    } catch (err) {
      console.error('[usePublisherGate] triggerPublish error:', err);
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
      if (!session) {
        setGateError('Session expired. Please sign in again.');
        return;
      }
      const db = supabase.setAuth(session.access_token);

      const { error } = await db
        .from('profiles')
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
      if (!session) {
        setGateError('Session expired. Please sign in again.');
        return;
      }
      const db = supabase.setAuth(session.access_token);

      // 1. Upsert publisher_profile
      const { error: upsertError } = await db
        .from('publisher_profile')
        .upsert(
          { publisher_id: uid, description: description || null, region: region || null },
          { onConflict: 'publisher_id' }
        );

      if (upsertError) throw upsertError;

      // 2. Update full_name in profiles if name changed
      const currentName = authProfile?.full_name;
      if (publisherName && publisherName.trim() !== currentName) {
        const { error: nameError } = await db
          .from('profiles')
          .update({ full_name: publisherName.trim() })
          .eq('id', uid);

        if (nameError) throw nameError;
        setAuthProfile(prev => prev ? { ...prev, full_name: publisherName.trim() } : prev);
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
    authProfile,     // profiles row
    isActionLoading, // loading flag for note/form actions
    gateError,       // error message if any
    triggerPublish,  // call on button click
    approveNote,     // call from PublisherNoteModal
    completeForm,    // call from PublisherDetailsForm
    closeGate,       // call on cancel
  };
}
