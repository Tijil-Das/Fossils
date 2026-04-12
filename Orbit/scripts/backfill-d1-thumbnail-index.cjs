'use strict';
const D1_URL = 'https://api.cloudflare.com/client/v4/accounts/dcd248cc6fdd43fb096f5367e7a0d845/d1/database/487da26c-948c-43d1-85c9-7f46bef71c06/query';
const TOKEN  = 'cfat_hJgflgg1j3tijoq6qs5jMYwa5goefAUBm9umhILXfb9d7225';
const SB_URL = 'https://wqpkigvdbxuzpjthnkyv.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxcGtpZ3ZkYnh1enBqdGhua3l2Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NDI4ODE4NCwiZXhwIjoyMDg5ODY0MTg0fQ.FGSlZJ7-NiSIMQiwnwyVo9y08Ef_7t29yrOq7CHAe_o';

async function d1(sql, params) {
    const r = await fetch(D1_URL, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql, params: params || [] })
    });
    const data = await r.json();
    if (!data.success) throw new Error(JSON.stringify(data.errors));
    return data.result?.[0]?.results ?? [];
}

async function run() {
    // Step 1: Add thumbnail_index column to D1 orbit-resources
    console.log('Step 1: Adding thumbnail_index column to D1...');
    try {
        await d1('ALTER TABLE "orbit-resources" ADD COLUMN thumbnail_index INTEGER');
        console.log('  Column added.');
    } catch (e) {
        const msg = e.message;
        if (msg.includes('duplicate column') || msg.includes('already exists')) {
            console.log('  Column already exists — skipping.');
        } else {
            throw e;
        }
    }

    // Step 2: Fetch all resources from Supabase
    console.log('Step 2: Fetching rows from Supabase...');
    const resp = await fetch(
        `${SB_URL}/rest/v1/resources?select=id,thumbnail_index&limit=10000`,
        { headers: { 'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}` } }
    );
    const rows = await resp.json();
    const valid = rows.filter(r => r.thumbnail_index != null);
    console.log(`  Found ${rows.length} total, ${valid.length} with thumbnail_index.`);

    // Step 3: Update D1 rows
    console.log('Step 3: Updating D1...');
    let ok = 0, fail = 0;
    for (const row of valid) {
        try {
            await d1('UPDATE "orbit-resources" SET thumbnail_index = ? WHERE id = ?', [row.thumbnail_index, row.id]);
            ok++;
            process.stdout.write(`\r  Updated ${ok}/${valid.length}...`);
        } catch (e) {
            console.error(`\n  Failed for ${row.id}: ${e.message}`);
            fail++;
        }
    }
    console.log(`\nDone. Updated=${ok}, Failed=${fail}`);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
