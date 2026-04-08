// scripts/migrateInterestProfiles.cjs
const fs = require('fs');
const path = require('path');

/**
 * Simple parser for .env files
 */
function parseEnv(filePath) {
    const result = {};
    if (!fs.existsSync(filePath)) {
        console.warn(`[EnvLoader] File not found: ${filePath}`);
        return result;
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const value = trimmed.slice(eqIdx + 1).trim();
        result[key] = value;
    }
    return result;
}

const env = parseEnv(path.join(__dirname, '../public/Credentials.env'));
const { CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID, CLOUDFLARE_API_TOKEN } = env;

if (!CLOUDFLARE_ACCOUNT_ID || !D1_DATABASE_ID || !CLOUDFLARE_API_TOKEN) {
    console.error("Missing Cloudflare D1 credentials in public/Credentials.env");
    process.exit(1);
}

const d1BaseUrl = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}`;

/**
 * Helper to query D1 via REST API
 */
async function queryD1(sql, params = []) {
    const res = await fetch(`${d1BaseUrl}/query`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ sql, params })
    });
    
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`D1 API error (${res.status}): ${text}`);
    }

    const data = await res.json();
    if (!data.success) {
        throw new Error(`D1 Query error: ${JSON.stringify(data.errors)}`);
    }
    return data.result?.[0]?.results || [];
}

async function migrate() {
    console.log("--- Starting Interest Profile Migration ---");
    console.log("Step 1: Fetching consolidation profiles from user_interest_profile...");
    const profiles = await queryD1("SELECT user_id, tag_weights FROM user_interest_profile");
    console.log(`Fetched ${profiles.length} profiles.`);

    let flattened = [];
    for (const p of profiles) {
        try {
            const weights = typeof p.tag_weights === 'string' ? JSON.parse(p.tag_weights) : (p.tag_weights || {});
            for (const [tag, weight] of Object.entries(weights)) {
                flattened.push({
                    user_id: p.user_id,
                    tag: tag,
                    weight: weight
                });
            }
        } catch (e) {
            console.warn(`Skipping profile for user ${p.user_id} due to JSON parse error: ${e.message}`);
        }
    }

    console.log(`Step 2: Prepared ${flattened.length} flattened tag records.`);

    if (flattened.length === 0) {
        console.log("No records to migrate.");
        return;
    }

    console.log("Step 3: Performing bulk-insert into tag_user_index using chunked batching...");

    // D1 has parameter limits (usually around 100 per statement for performance)
    const CHUNK_SIZE = 30; // 30 records * 3 params = 90 params per query
    let insertedCount = 0;

    for (let i = 0; i < flattened.length; i += CHUNK_SIZE) {
        const chunk = flattened.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => "(?, ?, ?)").join(", ");
        const params = chunk.map(r => [r.user_id, r.tag, r.weight]).flat();
        
        const sql = `INSERT OR REPLACE INTO tag_user_index (user_id, tag, weight) VALUES ${placeholders}`;
        
        try {
            await queryD1(sql, params);
            insertedCount += chunk.length;
            process.stdout.write(`\rProgress: ${insertedCount}/${flattened.length} records processed...`);
        } catch (e) {
            console.error(`\nError in batch starting at ${i}: ${e.message}`);
        }
    }

    console.log(`\n\n--- Migration Complete ---`);
    console.log(`Total Profiles Processed: ${profiles.length}`);
    console.log(`Total Tag Index Records Created/Updated: ${insertedCount}`);
}

migrate().catch(err => {
    console.error("\nFATAL ERROR DURING MIGRATION:");
    console.error(err);
    process.exit(1);
});
