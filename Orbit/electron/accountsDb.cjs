'use strict';

const path = require('path');
const fs   = require('fs');

let _db = null;

function getDb() {
    if (_db) return _db;

    const { app } = require('electron');
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });

    const dbPath = path.join(dir, 'orbit-accounts.db');
    const Database = require('better-sqlite3');
    _db = new Database(dbPath);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _initSchema();
    return _db;
}

function _initSchema() {
    _db.exec(`
        CREATE TABLE IF NOT EXISTS associated_accounts (
            gaia_id         TEXT PRIMARY KEY,
            email           TEXT NOT NULL,
            last_known_hash TEXT,
            last_updated    TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_aa_email        ON associated_accounts(email);
        CREATE INDEX IF NOT EXISTS idx_aa_last_updated ON associated_accounts(last_updated DESC);
    `);
    try {
        _db.exec(`ALTER TABLE associated_accounts ADD COLUMN last_transmitted TEXT;`);
    } catch (e) {
        // Ignore if column already exists
    }
}

function upsertAccount({ email, gaiaId, lastKnownHash }) {
    const d = getDb();
    const now = new Date().toISOString();
    d.prepare(`
        INSERT INTO associated_accounts (gaia_id, email, last_known_hash, last_updated)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(gaia_id) DO UPDATE SET
            email = excluded.email,
            last_known_hash = excluded.last_known_hash,
            last_updated = excluded.last_updated
    `).run(gaiaId, email, lastKnownHash || null, now);
}

function getAccount(gaiaId) {
    return getDb().prepare("SELECT * FROM associated_accounts WHERE gaia_id = ?").get(gaiaId);
}

function markAccountTransmitted(gaiaId) {
    const d = getDb();
    const now = new Date().toISOString();
    d.prepare("UPDATE associated_accounts SET last_transmitted = ? WHERE gaia_id = ?").run(now, gaiaId);
}

function listAccounts() {
    return getDb().prepare("SELECT * FROM associated_accounts ORDER BY last_updated DESC").all();
}

function closeAccountsDb() {
    if (_db) {
        try {
            _db.pragma('wal_checkpoint(TRUNCATE)');
            _db.close();
            console.log('[AccountsDB] Closed.');
        } catch (e) {
            console.warn('[AccountsDB] Close error:', e.message);
        }
        _db = null;
    }
}

module.exports = {
    getDb,
    upsertAccount,
    getAccount,
    listAccounts,
    closeAccountsDb,
    markAccountTransmitted
};
