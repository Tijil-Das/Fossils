/**
 * migrate-trigram-fts.cjs
 *
 * Rebuilds profiles_fts and publishers_fts virtual tables to use
 * tokenize='trigram'. Drops existing FTS tables, recreates them with the
 * trigram tokenizer, re-links INSERT/DELETE/UPDATE triggers, and
 * backfills all existing rows from the base tables.
 *
 * Run once: node scripts/migrate-trigram-fts.cjs
 */

'use strict';

const fs   = require('fs');
const path = require('path');

// ── Load Credentials ────────────────────────────────────────────────────────
const envPath = path.join(__dirname, '../public/Credentials.env');
const liveEnv = {};
if (fs.existsSync(envPath)) {
    fs.readFileSync(envPath, 'utf-8').split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx !== -1) liveEnv[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
        }
    });
}

const TURSO_URL   = liveEnv.TURSO_DATABASE_URL || process.env.TURSO_DATABASE_URL;
const TURSO_TOKEN = liveEnv.TURSO_AUTH_TOKEN   || process.env.TURSO_AUTH_TOKEN;

if (!TURSO_URL) {
    console.error('[migrate] TURSO_DATABASE_URL missing in Credentials.env — aborting.');
    process.exit(1);
}

const { createClient } = require('@libsql/client');
const db = createClient({ url: TURSO_URL, authToken: TURSO_TOKEN || '' });

// ── Migration Statements ─────────────────────────────────────────────────────
const STEPS = [
    // ── profiles_fts ──────────────────────────────────────────────────────────
    { label: 'Drop profiles_fts triggers (if any)',
      sql: `DROP TRIGGER IF EXISTS profiles_fts_insert` },
    { label: 'Drop profiles_fts delete trigger',
      sql: `DROP TRIGGER IF EXISTS profiles_fts_delete` },
    { label: 'Drop profiles_fts update trigger',
      sql: `DROP TRIGGER IF EXISTS profiles_fts_update` },
    { label: 'Drop profiles_fts table',
      sql: `DROP TABLE IF EXISTS profiles_fts` },
    { label: 'Create profiles_fts with trigram tokenizer',
      sql: `CREATE VIRTUAL TABLE profiles_fts
            USING fts5(
                full_name,
                email,
                id        UNINDEXED,
                short_code UNINDEXED,
                tokenize  = 'trigram'
            )` },
    { label: 'Backfill profiles_fts from profiles',
      sql: `INSERT INTO profiles_fts (full_name, email, id, short_code)
            SELECT full_name, email, id, short_code FROM profiles` },
    { label: 'Create profiles_fts INSERT trigger',
      sql: `CREATE TRIGGER profiles_fts_insert AFTER INSERT ON profiles BEGIN
                INSERT INTO profiles_fts (full_name, email, id, short_code)
                VALUES (new.full_name, new.email, new.id, new.short_code);
            END` },
    { label: 'Create profiles_fts DELETE trigger',
      sql: `CREATE TRIGGER profiles_fts_delete AFTER DELETE ON profiles BEGIN
                DELETE FROM profiles_fts WHERE id = old.id;
            END` },
    { label: 'Create profiles_fts UPDATE trigger',
      sql: `CREATE TRIGGER profiles_fts_update AFTER UPDATE ON profiles BEGIN
                DELETE FROM profiles_fts WHERE id = old.id;
                INSERT INTO profiles_fts (full_name, email, id, short_code)
                VALUES (new.full_name, new.email, new.id, new.short_code);
            END` },

    // ── publishers_fts ────────────────────────────────────────────────────────
    { label: 'Drop publishers_fts triggers (if any)',
      sql: `DROP TRIGGER IF EXISTS publishers_fts_insert` },
    { label: 'Drop publishers_fts delete trigger',
      sql: `DROP TRIGGER IF EXISTS publishers_fts_delete` },
    { label: 'Drop publishers_fts update trigger',
      sql: `DROP TRIGGER IF EXISTS publishers_fts_update` },
    { label: 'Drop publishers_fts table',
      sql: `DROP TABLE IF EXISTS publishers_fts` },
    { label: 'Create publishers_fts with trigram tokenizer',
      sql: `CREATE VIRTUAL TABLE publishers_fts
            USING fts5(
                full_name,
                email,
                publisher_id UNINDEXED,
                short_code   UNINDEXED,
                tokenize     = 'trigram'
            )` },
    { label: 'Backfill publishers_fts from publishers',
      sql: `INSERT INTO publishers_fts (full_name, email, publisher_id, short_code)
            SELECT full_name, email, publisher_id, short_code FROM publishers` },
    { label: 'Create publishers_fts INSERT trigger',
      sql: `CREATE TRIGGER publishers_fts_insert AFTER INSERT ON publishers BEGIN
                INSERT INTO publishers_fts (full_name, email, publisher_id, short_code)
                VALUES (new.full_name, new.email, new.publisher_id, new.short_code);
            END` },
    { label: 'Create publishers_fts DELETE trigger',
      sql: `CREATE TRIGGER publishers_fts_delete AFTER DELETE ON publishers BEGIN
                DELETE FROM publishers_fts WHERE publisher_id = old.publisher_id;
            END` },
    { label: 'Create publishers_fts UPDATE trigger',
      sql: `CREATE TRIGGER publishers_fts_update AFTER UPDATE ON publishers BEGIN
                DELETE FROM publishers_fts WHERE publisher_id = old.publisher_id;
                INSERT INTO publishers_fts (full_name, email, publisher_id, short_code)
                VALUES (new.full_name, new.email, new.publisher_id, new.short_code);
            END` },
];

// ── Execute ──────────────────────────────────────────────────────────────────
async function run() {
    console.log('[migrate] Starting Trigram FTS migration...\n');
    for (const step of STEPS) {
        try {
            await db.execute({ sql: step.sql, args: [] });
            console.log(`  ✅  ${step.label}`);
        } catch (err) {
            console.error(`  ❌  ${step.label}\n      ${err.message}`);
            process.exit(1);
        }
    }
    console.log('\n[migrate] ✅ Migration complete. Both FTS tables are now trigram-enabled.');
}

run().catch(err => {
    console.error('[migrate] Fatal:', err);
    process.exit(1);
});
