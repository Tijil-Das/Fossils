import { supabaseWithJwt } from './supabaseWithJwt';
import { CustomAuth } from './CustomAuth';

import { useUIStore } from './uiStore';

// Drive Auth Utility

/**
 * Core logic for initiating Google Drive Incremental Authorization 
 * and storing the tokens. Returns a boolean indicating success.
 * Does NOT throw unhandled errors or show alerts (except on the caller side).
 */
export async function connectGoogleDriveCore() {
  try {
    // 1. Ensure user is logged in and session is valid
    const session = await CustomAuth.getValidSession();

    if (!session || CustomAuth.isExpired()) {
      throw new Error("You must be logged into Orbit to publish resources.");
    }

    const userEmail = session.user.email;

    // Trigger the global UI spinner in App.jsx
    window.dispatchEvent(new CustomEvent('orbit-drive-auth-started'));

    // 2. Instruct Electron Main Process to handle System Browser OAuth and Token Exchange
    const { ipcRenderer } = window.require('electron');
    const result = await ipcRenderer.invoke('google-drive-system-auth', userEmail);

    if (!result || !result.success || !result.tokenData) {
      throw new Error("Failed to secure authorization tokens locally.");
    }

    const { access_token, refresh_token, expires_in } = result.tokenData;

    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + (expires_in || 3600));

    // 3. Upsert tokens directly into Supabase with authenticated client
    const db = supabaseWithJwt(session.access_token);
    const { error: upsertError } = await db
      .from('publisher_tokens')
      .upsert(
        {
          user_id: session.user.id,
          drive_access_token: access_token,
          ...(refresh_token ? { drive_refresh_token: refresh_token } : {}),
          token_expiry: expiresAt.toISOString(),
          updated_at: new Date().toISOString()
        },
        { onConflict: 'user_id' }
      );

    if (upsertError) {
      throw new Error(`Database Error saving Drive tokens: ${upsertError.message}`);
    }

    useUIStore.getState().setHasDriveTokens(true);

    return true;

  } catch (error) {
    console.error('[driveAuth] Error:', error);
    // Dispatch an error event so App.jsx / callers can surface the error to the user
    window.dispatchEvent(new CustomEvent('orbit-drive-auth-error', { detail: { message: error.message } }));
    return false;
  } finally {
    // Hide the global UI spinner
    window.dispatchEvent(new CustomEvent('orbit-drive-auth-finished'));
  }
}

/**
 * Wrapper for backward compatibility or direct UI calls that 
 * want an alert upon completion.
 */
export async function connectGoogleDrive() {
  const success = await connectGoogleDriveCore();
  if (success) {
    alert('Successfully connected Google Drive!');
  } else {
    alert("Failed to connect Google Drive.");
  }
}
