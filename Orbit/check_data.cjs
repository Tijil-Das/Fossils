const { createClient } = require('@libsql/client');
require('dotenv').config({ path: './public/Credentials.env' });

async function check() {
    const url = process.env.TURSO_SF_URL;
    const authToken = process.env.TURSO_SF_DB_TOKEN;
    const turso = createClient({ url, authToken });

    const res = await turso.execute("SELECT * FROM follower_count;");
    console.log("follower_count data:", res.rows);
    
    const res2 = await turso.execute("SELECT * FROM follows;");
    console.log("follows data:", res2.rows);

    const devicesUrl = process.env.TURSO_DEVICES_DB_URL;
    const devicesToken = process.env.TURSO_DEVICES_DB_TOKEN;
    const tursoD = createClient({ url: devicesUrl, authToken: devicesToken });

    const res3 = await tursoD.execute("SELECT * FROM devices;");
    console.log("devices data:", res3.rows);
}

check();
