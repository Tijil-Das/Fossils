'use strict';

/**
 * setupSecrets.cjs — One-time developer setup script.
 *
 * Reads GOOGLE_CLIENT_SECRET, ORBIT_WORKER_SECRET, and SUPABASE_JWT_SECRET
 * from OS environment variables and stores them in the DPAPI-encrypted
 * secrets vault (userData/secrets.enc.json).
 *
 * Run ONCE from a terminal where the secrets are already set as env vars:
 *
 *   PowerShell:
 *     $env:GOOGLE_CLIENT_SECRET='GOCSPX-...'
 *     $env:ORBIT_WORKER_SECRET='orbit_sec_...'
 *     $env:SUPABASE_JWT_SECRET='your-supabase-jwt-secret'
 *     npx electron electron/setupSecrets.cjs
 *
 * After running, none of these secrets need to be set as environment
 * variables for normal app use — they are loaded from the DPAPI vault.
 *
 * This script exits immediately after saving. It is NOT part of the app bundle.
 */

const { app, safeStorage } = require('electron');
app.setPath('userData', require('path').join(app.getPath('appData'), 'Orbit'));

app.whenReady().then(() => {
    let googleSecret = process.env.GOOGLE_CLIENT_SECRET;
    let workerSecret = process.env.ORBIT_WORKER_SECRET;
    let jwtSecret    = process.env.SUPABASE_JWT_SECRET;

    // Delete from process.env immediately — even if validation below fails.
    // We work only from local copies from this point onward.
    try {
        delete process.env.GOOGLE_CLIENT_SECRET;
        delete process.env.ORBIT_WORKER_SECRET;
        delete process.env.SUPABASE_JWT_SECRET;
    } catch (_) {}

    if (!googleSecret || !workerSecret || !jwtSecret) {
        console.error(
            '[setupSecrets] ERROR: Missing one or more required secrets in the environment.\n' +
            'Set ALL THREE first, then re-run this script:\n' +
            '  PowerShell:\n' +
            '    $env:GOOGLE_CLIENT_SECRET=\'your_google_secret_here\'\n' +
            '    $env:ORBIT_WORKER_SECRET=\'your_worker_secret_here\'\n' +
            '    $env:SUPABASE_JWT_SECRET=\'your_supabase_jwt_secret\'\n' +
            '  npx electron electron/setupSecrets.cjs'
        );
        googleSecret = workerSecret = jwtSecret = null;
        app.exit(1);
        return;
    }

    if (!safeStorage.isEncryptionAvailable()) {
        console.error('[setupSecrets] ERROR: safeStorage (DPAPI) is not available on this device.');
        googleSecret = workerSecret = jwtSecret = null;
        app.exit(1);
        return;
    }

    const { saveSecret } = require('./secretVault.cjs');
    try {
        saveSecret('google_client_secret',  googleSecret);
        saveSecret('orbit_worker_secret',   workerSecret);
        saveSecret('supabase_jwt_secret',   jwtSecret);

        console.log(
            '[setupSecrets] \u2713 All 3 secrets saved to DPAPI vault.\n' +
            '  You no longer need to set env vars for normal app use.\n' +
            '  Vault location: ' + require('path').join(app.getPath('userData'), 'secrets.enc.json')
        );
    } finally {
        // Zero local copies regardless of save success or failure
        googleSecret = workerSecret = jwtSecret = null;
    }

    app.exit(0);
});
