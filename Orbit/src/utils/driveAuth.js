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

    // 2. Instruct Electron Main Process to handle System Browser OAuth
    const { ipcRenderer } = window.require('electron');
    const { code, redirectUri } = await ipcRenderer.invoke('google-drive-system-auth', userEmail);

    if (!code) throw new Error("No authorization code received.");

    // 3. Send securely received code to Edge Function for Token Exchange & Store
    const { data, error: edgeError } = await supabase.functions.invoke('store-drive-tokens', {
      body: {
        code,
        redirect_uri: redirectUri
      }
    });

    if (edgeError) {
      throw new Error(edgeError.message || "Failed to connect to backend service.");
    }

    if (data && data.success === false) {
      throw new Error(data.error || "Failed to secure authorization tokens.");
    }

    alert('Successfully connected Google Drive!');

  } catch (error) {
    alert(error.message || "Failed to connect Google Drive.");
  } finally {
    // Hide the global UI spinner
    window.dispatchEvent(new CustomEvent('orbit-drive-auth-finished'));
  }
}
