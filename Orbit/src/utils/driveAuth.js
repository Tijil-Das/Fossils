import { supabase } from '../supabaseClient';

// Drive Auth Utility

/**
 * Initiates the Google Drive Incremental Authorization Flow using the System Browser
 * so that Google's security checks accept the OAuth request.
 */
export async function connectGoogleDrive() {
  try {
    // 1. Ensure user is logged in natively
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    
    if (sessionError || !session) {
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

    // 3. Upsert tokens directly into Supabase
    const { error: upsertError } = await supabase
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
      throw new Error("Database Error: " + upsertError.message);
    }

    alert('Successfully connected Google Drive!');

  } catch (error) {
    alert(error.message || "Failed to connect Google Drive.");
  } finally {
    // Hide the global UI spinner
    window.dispatchEvent(new CustomEvent('orbit-drive-auth-finished'));
  }
}
