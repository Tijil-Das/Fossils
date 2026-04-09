const fs = require('fs');
const path = require('path');

function parseEnv(filePath) {
    const result = {};
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        result[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
    }
    return result;
}

const env = parseEnv(path.join(__dirname, 'public/Credentials.env'));

async function test() {
    const d1Url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}/query`;
    console.log("Testing D1 URL:", d1Url);
    const d1Query = {
        sql: `SELECT r.*, f.rank 
              FROM user_feed f 
              JOIN "orbit-resources" r ON f.resource_id = r.id 
              WHERE f.user_id = ? AND f.session_id = ? AND f.rank > ? 
              ORDER BY f.rank ASC 
              LIMIT 200`,
        params: ['test_user', 'global', 0]
    };
    
    // Test the exact request body we send in main.cjs
    try {
        const response = await fetch(d1Url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(d1Query)
        });
        
        const text = await response.text();
        console.log("Status:", response.status);
        console.log("Response:", text);
    } catch(err) {
        console.error("Fetch failed:", err);
    }
}
test();
