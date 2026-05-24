'use strict';

/**
 * setupSecrets.cjs — One-time developer setup script.
 *
 * Reads GOOGLE_CLIENT_SECRET from the OS environment variable and stores it
 * in the DPAPI-encrypted secrets vault (userData/secrets.enc.json).
 *
 * Run ONCE from a terminal where the secret is already set as an env var:
 *
 *   PowerShell:
 *     $env:GOOGLE_CLIENT_SECRET='GOCSPX-...'
 *     npx electron electron/setupSecrets.cjs
 *
 * After running, GOOGLE_CLIENT_SECRET no longer needs to be set in the
 * environment for normal app use — it is loaded from the DPAPI vault.
 *
 * This script exits immediately after saving. It is NOT part of the app bundle.
 */

const { app, safeStorage } = require('electron');

app.whenReady().then(() => {
    const secret = process.env.GOOGLE_CLIENT_SECRET;

    if (!secret) {
        console.error(
            '[setupSecrets] ERROR: GOOGLE_CLIENT_SECRET is not set in the environment.\n' +
            'Set it first, then re-run this script:\n' +
            '  PowerShell: $env:GOOGLE_CLIENT_SECRET=\'your_secret_here\'\n' +
            '  npx electron electron/setupSecrets.cjs'
        );
        app.exit(1);
        return;
    }

    if (!safeStorage.isEncryptionAvailable()) {
        console.error('[setupSecrets] ERROR: safeStorage (DPAPI) is not available on this device.');
        app.exit(1);
        return;
    }

    const { saveSecret } = require('./secretVault.cjs');
    saveSecret('google_client_secret', secret);

    console.log(
        '[setupSecrets] ✓ GOOGLE_CLIENT_SECRET saved to DPAPI vault.\n' +
        '  You no longer need to set the env var for normal app use.\n' +
        '  Vault location: ' + require('path').join(app.getPath('userData'), 'secrets.enc.json')
    );

    app.exit(0);
});
