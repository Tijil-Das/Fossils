const { createClient } = require('@libsql/client');
const { getEnv } = require('./electron/env.cjs');

async function addIndex() {
    const liveEnv = getEnv();
    const url = liveEnv.TURSO_DATABASE_URL;
    const token = liveEnv.TURSO_AUTH_TOKEN;

    if (!url || !token) {
        console.error('Missing Turso credentials');
        return;
    }

    const client = createClient({ url, authToken: token });

    try {
        console.log('Creating index on device_id...');
        await client.execute('CREATE INDEX IF NOT EXISTS idx_devices_device_id ON devices (device_id);');
        console.log('Successfully created index.');
    } catch (e) {
        console.error('Error:', e);
    } finally {
        client.close();
    }
}

addIndex();
