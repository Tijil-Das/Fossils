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
 *     $env:ORBIT_WORKER_SECRET='orbit_sec_...'
 *     npx electron electron/setupSecrets.cjs
 *
 * After running, GOOGLE_CLIENT_SECRET no longer needs to be set in the
 * environment for normal app use — it is loaded from the DPAPI vault.
 *
 * This script exits immediately after saving. It is NOT part of the app bundle.
 */

const { app, safeStorage } = require('electron');

app.whenReady().then(() => {
    const googleSecret = process.env.GOOGLE_CLIENT_SECRET;
    const workerSecret = process.env.ORBIT_WORKER_SECRET;

    if (!googleSecret || !workerSecret) {
        console.error(
            '[setupSecrets] ERROR: Missing GOOGLE_CLIENT_SECRET or ORBIT_WORKER_SECRET in the environment.\n' +
            'Set BOTH first, then re-run this script:\n' +
            '  PowerShell:\n' +
            '    $env:GOOGLE_CLIENT_SECRET=\'your_google_secret_here\'\n' +
            '    $env:ORBIT_WORKER_SECRET=\'your_worker_secret_here\'\n' +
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
    saveSecret('google_client_secret', googleSecret);
    saveSecret('orbit_worker_secret', workerSecret);

    console.log(
        '[setupSecrets] ✓ Secrets saved to DPAPI vault.\n' +
        '  You no longer need to set the env var for normal app use.\n' +
        '  Vault location: ' + require('path').join(app.getPath('userData'), 'secrets.enc.json')
    );

    app.exit(0);
});
