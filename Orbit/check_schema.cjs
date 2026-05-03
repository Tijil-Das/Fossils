const { createClient } = require('@libsql/client');
require('dotenv').config({ path: './public/Credentials.env' });

async function check() {
    const url = process.env.TURSO_SF_URL;
    const authToken = process.env.TURSO_SF_DB_TOKEN;

    if (!url || !authToken) {
        console.error("Missing SF credentials");
        return;
    }

    const turso = createClient({ url, authToken });

    try {
        const res = await turso.execute("PRAGMA table_info(follower_count);");
        console.log("follower_count columns:", res.rows.map(r => r.name));
        
        const res2 = await turso.execute("PRAGMA table_info(follows);");
        console.log("follows columns:", res2.rows.map(r => r.name));
    } catch (e) {
        console.error("Error:", e);
    }
}

check();
